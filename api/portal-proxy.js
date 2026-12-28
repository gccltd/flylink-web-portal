import { isIP } from "node:net";

const UPSTREAM_ORIGIN = "https://portal.gccwebos.com";
// Support user surface: the relay route deployed 2026-12-12
// (/api/me/support-requests* -> Worker /v1/me/support-requests*). The
// browser only ever calls same-origin /api/read|write/v1/me/support-
// requests*; this proxy forwards Bearer (+ Idempotency-Key on writes)
// to the relay and never forwards cookies on that surface.
//
// Relay-bound surfaces (support, assistant chat, giftcard and
// ads-consent writes below) bypass the
// BWH portal read/write proxies, which inject x-flylink-ingress-key
// from their server env. This BFF must therefore inject the same
// header itself, server-side only, from the Vercel project env vars
// PORTAL_READ_RELAY_INGRESS_KEY / PORTAL_WRITE_RELAY_INGRESS_KEY
// (already configured for Production). The key never reaches the
// browser: a browser-supplied x-flylink-ingress-key is never
// forwarded, the header is set only on relay-bound requests (never
// toward portal.gccwebos.com), and a missing/blank env value fails
// closed with 503 before any upstream call instead of relaying a
// request the relay would reject 401.
const SUPPORT_RELAY_ORIGIN = "https://agent-control.flinkvpn.com";
const SUPPORT_READ_PATH = /^\/api\/read\/v1\/me\/support-requests(?:\/[A-Za-z0-9_-]+)?$/u;
const SUPPORT_WRITE_PATH = /^\/api\/write\/v1\/me\/support-requests(?:\/[A-Za-z0-9_-]+\/messages)?$/u;
// Notification center surface (2026-12-28): same relay shape as
// support (/api/me/notifications* -> Worker /v1/me/notifications*).
// Reads are the list + unread-count; writes are single mark-read and
// mark-all-read. Bearer (+ Idempotency-Key on writes), ingress key
// injected server-side, cookies never forwarded.
const NOTIFICATIONS_READ_PATH = /^\/api\/read\/v1\/me\/notifications(?:\/unread-count)?$/u;
const NOTIFICATIONS_WRITE_PATH = /^\/api\/write\/v1\/me\/notifications\/(?:read-all|[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/read)$/u;
// AI support assistant chat (2026-12-14): exact BFF write path,
// forwarded to the relay user surface (/api/me/support-assistant/
// respond -> Worker /v1/me/support-assistant/respond, relay kind
// assistant_chat). Bearer <redacted> no Idempotency-Key (chat is
// not a business write); the SSE response streams through unbuffered
// with a longer upstream timeout than ordinary JSON calls.
const ASSISTANT_BFF_PATH = "/api/write/v1/me/support-assistant/respond";
// Giftcard gift-email (2026-12-14): exact BFF write path forwarded
// straight to the relay user surface (assistant_chat precedent),
// because the BWH portal write proxy does not carry this route yet.
// Bearer + Idempotency-Key forward; the write ingress key is
// injected server-side. The body carries the held code + recipient
// address; neither is logged here. Email is an optional delivery
// channel for the claim link, never a claim restriction; the
// Worker fails closed 503 email_not_configured until a mail
// provider is configured.
const GIFT_EMAIL_BFF_PATH = "/api/write/v1/me/giftcard/gift-email";
// Giftcard mall purchase surface (2026-12-14): purchase + reissue are
// POST writes and my-gifts is a GET, all on the write surface and all
// forwarded straight to the relay user surface like gift-email
// (Bearer <redacted> Idempotency-Key on the POSTs; write ingress injected
// server-side; cookies never forwarded). The purchase body carries
// offerRef + themeId; the response carries the claim code — neither
// is logged here.
const GIFT_PURCHASE_BFF_PATH = "/api/write/v1/me/giftcard/purchase";
const GIFT_MY_GIFTS_BFF_PATH = "/api/write/v1/me/giftcard/my-gifts";
const GIFT_REISSUE_BFF_PATH = /^\/api\/write\/v1\/me\/giftcard\/my-gifts\/[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/reissue$/u;
// Ads consent decision write (2026-12-14): exact BFF write path
// forwarded straight to the relay user surface (gift-email
// precedent). The BWH portal write proxy does not carry this route:
// forwarding there returned 401 Unauthorized for signed-in users
// while the relay route (Worker POST /v1/me/ads-consent) accepts
// the same Bearer + Idempotency-Key. Body is only {decision}; the
// account is resolved server-side from the token binding. The
// read surface stays on the portal upstream, which serves it.
const ADS_CONSENT_BFF_PATH = "/api/write/v1/me/ads-consent";
const ASSISTANT_UPSTREAM_TIMEOUT_MS = 60_000;
const PORTAL_COOKIE_NAME = "__Host-PortalSession";
const PORTAL_CONTEXT_PATTERN = /^portalctx_[0-9a-f]{64}$/u;
const MAX_REQUEST_BODY_BYTES = 64 * 1024;
const MAX_RESPONSE_BODY_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 8_000;

const READABLE_PATHS = [
  /^\/api\/portal\/browser-session$/u,
  /^\/api\/portal\/ads-consent$/u,
  /^\/api\/portal\/security\/current$/u,
  /^\/api\/portal\/access-requests\/current$/u,
  /^\/api\/portal\/resources\/current(?:\/overview)?$/u,
  /^\/api\/portal\/catalog\/offers(?:\/[A-Za-z0-9_-]+)?$/u,
  /^\/api\/portal\/commerce\/model$/u,
  /^\/api\/portal\/commerce\/plan-switch\/state$/u,
  /^\/api\/portal\/commerce\/orders(?:\/[A-Za-z0-9_-]+)?$/u,
  /^\/api\/portal\/commerce\/deferred\/offers(?:\/[A-Za-z0-9_-]+)?$/u,
  /^\/api\/portal\/commerce\/deferred\/transitions(?:\/[A-Za-z0-9_-]+)?$/u,
  /^\/api\/portal\/coins\/wallet$/u,
  /^\/api\/portal\/coins\/wallet\/ledger$/u,
  /^\/api\/portal\/coins\/recharge\/offers$/u,
  /^\/api\/portal\/coins\/recharge\/orders(?:\/[A-Za-z0-9_-]+)?$/u,
  /^\/api\/portal\/referral(?:\/(?:profile|performance))?$/u,
];

const ALLOWED_POST_PATHS = new Set([
  "/api/portal/browser-session/logout",
  "/api/portal/human-challenges",
  "/api/portal/password/session",
  "/api/portal/password/second-factor",
  "/api/portal/session",
  "/api/portal/commerce/checkout-preview",
  "/api/portal/commerce/deferred/checkout-preview",
]);

// Query parameters the Preview proxy may forward to the real Portal, per
// endpoint. Vercel appends the rewrite capture as `path=<captured>` to the
// proxy invocation, so every other parameter must be explicitly allowed:
// anything not listed here is dropped. That matters because the backend
// rejects any `?` in the raw URL of browser-session bootstrap and logout
// with 403, so a forwarded routing artifact would break the whole login
// flow in either Vercel environment. Endpoints not listed here forward no query parameters.
// Formal-backend (Cognito) BFF surface: same-origin /api/read/v1/* GETs
// and /api/write/v1/* POSTs forward to the Portal BFF with the Cognito
// Bearer token (and Idempotency-Key on writes). No Portal cookie is
// forwarded on this surface -- no dual recognition with BWH sessions.
const BFF_READABLE_PATHS = [
  /^\/api\/read\/v1\/me$/u,
  /^\/api\/read\/v1\/me\/ads-consent$/u,
  /^\/api\/read\/v1\/me\/entitlements$/u,
  /^\/api\/read\/v1\/me\/usage$/u,
  /^\/api\/read\/v1\/me\/wallet$/u,
  /^\/api\/read\/v1\/me\/wallet\/ledger$/u,
  /^\/api\/read\/v1\/me\/commerce\/orders(?:\/[A-Za-z0-9_-]+)?$/u,
  /^\/api\/read\/v1\/me\/recharge\/orders(?:\/[A-Za-z0-9_-]+)?$/u,
  /^\/api\/read\/v1\/me\/referral\/(?:profile|performance)$/u,
  /^\/api\/read\/v1\/catalog\/offers(?:\/[A-Za-z0-9][A-Za-z0-9._:-]{0,127})?$/u,
  /^\/api\/read\/v1\/me\/plan-switch\/state$/u,
  /^\/api\/read\/v1\/me\/deferred\/transitions(?:\/[A-Za-z0-9][A-Za-z0-9._:-]{0,127})?$/u,
  /^\/api\/read\/v1\/me\/subscription\/requests$/u,
  /^\/api\/read\/v1\/recharge\/offers$/u,
  /^\/api\/read\/v1\/me\/support-requests(?:\/[A-Za-z0-9_-]+)?$/u,
  /^\/api\/read\/v1\/me\/notifications(?:\/unread-count)?$/u,
];

const BFF_WRITE_PATHS = new Set([
  "/api/write/v1/me/checkout/quote",
  "/api/write/v1/me/checkout/confirm",
  "/api/write/v1/me/checkout/cancel",
  "/api/write/v1/me/recharge/orders",
  "/api/write/v1/me/referral/link",
  "/api/write/v1/me/subscription/generate",
  "/api/write/v1/me/subscription/reveal",
  "/api/write/v1/me/subscription/reset",
  "/api/write/v1/me/registration/provision",
  "/api/write/v1/me/giftcard/redeem",
  "/api/write/v1/me/giftcard/gift-email",
  "/api/write/v1/me/giftcard/purchase",
  "/api/write/v1/giftcard/preview",
  "/api/write/v1/me/giftcard/preview",
  "/api/write/v1/me/support-requests",
  "/api/write/v1/me/notifications/read-all",
  "/api/write/v1/me/ads-consent",
  // Desktop web-login confirm (2026-12-22): generic BFF write to the
  // portal upstream (BWH write proxy -> relay -> Worker), Bearer +
  // Idempotency-Key forwarded, no cookie. The backend flag
  // DESKTOP_WEB_LOGIN_ENABLED (default off) governs availability;
  // redeem/refresh/revoke are desktop-direct and never enter here.
  "/api/write/v1/desktop-login/confirm",
  ASSISTANT_BFF_PATH,
]);

// Dynamic write paths (one id segment): support replies, gift
// reissue and the notification single mark-read only.
const BFF_WRITE_PATH_PATTERNS = [
  /^\/api\/write\/v1\/me\/support-requests\/supt_[a-z0-9]+_[a-z0-9]{6}\/messages$/u,
  /^\/api\/write\/v1\/me\/giftcard\/my-gifts\/[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/reissue$/u,
  /^\/api\/write\/v1\/me\/notifications\/[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/read$/u,
];

const BFF_READ_QUERY_PARAMS = new Set([
  "limit",
  "afterOccurredAt",
  "afterEntryRef",
  "afterCreatedAt",
  "afterOrderRef",
]);

const ALLOWED_QUERY_PARAMS = new Map([
  ["/api/portal/coins/wallet/ledger", new Set(["page", "limit", "afterOccurredAt", "afterEntryRef"])],
  ["/api/portal/access-requests/current", new Set(["portalUserRef"])],
  ["/api/portal/commerce/orders", new Set(["limit", "afterCreatedAt", "afterOrderRef"])],
]);

function readHeader(req, name) {
  const value = req?.headers?.[name.toLowerCase()];
  if (Array.isArray(value)) return value.length === 1 ? value[0] : undefined;
  return typeof value === "string" ? value : undefined;
}

function normalizedHost(value) {
  if (typeof value !== "string" || !value.trim() || /[\s/@?#,]/u.test(value)) return null;
  try {
    const parsed = new URL("https://" + value.trim());
    if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
    return parsed.host.toLowerCase();
  } catch {
    return null;
  }
}

function sendJson(res, status, body, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Cookie, Origin");
  for (const [name, value] of Object.entries(extraHeaders)) {
    if (value !== undefined && value !== null) res.setHeader(name, value);
  }
  res.end(JSON.stringify(body));
}

function resolvePortalRequestUrl(requestUrl, requestHost) {
  let parsed;
  try {
    parsed = new URL(requestUrl || "/", "https://" + requestHost);
  } catch {
    return { error: "invalid_request_url" };
  }

  const capturedPaths = parsed.searchParams.getAll("__portal_path");
  if (capturedPaths.length !== 1) return { error: "invalid_portal_path" };

  const capturedPath = capturedPaths[0];
  if (!capturedPath || capturedPath.length > 512 || /[%\\?#\u0000-\u001f]/u.test(capturedPath)) {
    return { error: "invalid_portal_path" };
  }

  const segments = capturedPath.split("/");
  if (segments.some((segment) => !/^[A-Za-z0-9_-]+$/u.test(segment))) {
    return { error: "invalid_portal_path" };
  }

  const pathname = "/api/portal/" + segments.join("/");
  const allowedQuery = ALLOWED_QUERY_PARAMS.get(pathname) ?? new Set();
  const query = new URLSearchParams();
  for (const [key, value] of parsed.searchParams) {
    if (key !== "__portal_path" && allowedQuery.has(key)) query.append(key, value);
  }

  return { pathname, query };
}

function resolveBffRequestUrl(requestUrl, requestHost) {
  let parsed;
  try {
    parsed = new URL(requestUrl || "/", "https://" + requestHost);
  } catch {
    return { error: "invalid_request_url" };
  }

  const readPaths = parsed.searchParams.getAll("__read_path");
  const writePaths = parsed.searchParams.getAll("__write_path");
  if (readPaths.length + writePaths.length !== 1) return null;
  const surface = readPaths.length === 1 ? "read" : "write";
  const capturedPath = (readPaths[0] ?? writePaths[0]) || "";
  if (!capturedPath || capturedPath.length > 512 || /[%\\?#\u0000-\u001f]/u.test(capturedPath)) {
    return { error: "invalid_bff_path" };
  }
  const segments = capturedPath.split("/");
  if (segments.some((segment) => !/^[A-Za-z0-9_-]+$/u.test(segment))) {
    return { error: "invalid_bff_path" };
  }

  const pathname = `/api/${surface}/` + segments.join("/");
  const query = new URLSearchParams();
  if (surface === "read") {
    // Support reads forward limit/cursor plus the Support Center
    // list filters (status/category/q, pending final alignment with
    // the parallel backend follow-up); other reads keep their
    // existing cursor-pair parameters.
    const allowedQuery = SUPPORT_READ_PATH.test(pathname)
      ? new Set(["limit", "cursor", "status", "category", "q"])
      : NOTIFICATIONS_READ_PATH.test(pathname)
        ? new Set(["limit", "cursor", "platform", "appVersion"])
        : BFF_READ_QUERY_PARAMS;
    for (const [key, value] of parsed.searchParams) {
      if (key !== "__read_path" && allowedQuery.has(key)) {
        query.append(key, value);
      }
    }
  }
  return { surface, pathname, query };
}

function readPortalCookie(cookieHeader) {
  if (!cookieHeader) return { cookie: undefined };
  const matches = String(cookieHeader)
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(PORTAL_COOKIE_NAME + "="));

  if (matches.length > 1) return { error: "duplicate_portal_cookie" };
  if (matches.length === 0) return { cookie: undefined };

  const value = matches[0].slice(PORTAL_COOKIE_NAME.length + 1);
  if (!/^[A-Za-z0-9_-]{43}$/u.test(value)) {
    return { error: "invalid_portal_cookie" };
  }
  return { cookie: matches[0] };
}

function isAllowedRead(pathname) {
  return READABLE_PATHS.some((pattern) => pattern.test(pathname));
}

function requestBody(req, contentType) {
  if (!contentType || !/^application\/json(?:\s*;|$)/iu.test(contentType)) {
    return { error: "json_content_type_required", status: 415 };
  }

  const body = req?.body;
  if (body === undefined || body === null) return { body: "{}" };
  if (typeof body === "string") {
    if (Buffer.byteLength(body, "utf8") > MAX_REQUEST_BODY_BYTES) {
      return { error: "request_body_too_large", status: 413 };
    }
    try {
      JSON.parse(body);
    } catch {
      return { error: "invalid_json_body", status: 400 };
    }
    return { body };
  }
  if (typeof body !== "object" || Array.isArray(body) || Buffer.isBuffer(body)) {
    return { error: "invalid_json_body", status: 400 };
  }

  let serialized;
  try {
    serialized = JSON.stringify(body);
  } catch {
    return { error: "invalid_json_body", status: 400 };
  }
  if (Buffer.byteLength(serialized, "utf8") > MAX_REQUEST_BODY_BYTES) {
    return { error: "request_body_too_large", status: 413 };
  }
  return { body: serialized };
}

function getSetCookies(headers) {
  if (typeof headers?.getSetCookie === "function") return headers.getSetCookie();
  const single = headers?.get?.("set-cookie");
  return single ? [single] : [];
}

export function createPortalApiProxyHandler({
  fetchImpl = globalThis.fetch,
  env = process.env,
  upstreamOrigin = UPSTREAM_ORIGIN,
} = {}) {
  return async function portalApiProxy(req, res) {
    const method = String(req?.method || "GET").toUpperCase();
    // Served under portal.flinkvpn.com/web via a cross-project
    // rewrite, the function sees the deployment host; the original
    // host rides in x-forwarded-host. Only the two known product
    // hosts may claim it.
    const forwardedHost = normalizedHost(readHeader(req, "x-forwarded-host"));
    const requestHost = forwardedHost === "portal.flinkvpn.com"
      || forwardedHost === "web.flinkvpn.com"
      ? forwardedHost
      : normalizedHost(readHeader(req, "host"));
    // Preview deployments accept only their deployment or branch host.
    // Production accepts only the project's stable production domain
    // plus portal.flinkvpn.com, where this desktop app is served
    // under /web (its same-origin BFF calls use the /web/api prefix so
    // they reach this project instead of the mobile portal project
    // that owns the root /api surface); do not trust a branch alias
    // or arbitrary deployment URL in the production env.
    const configuredHosts = env.VERCEL_ENV === "preview"
      ? [env.VERCEL_URL, env.VERCEL_BRANCH_URL]
      : env.VERCEL_ENV === "production"
        ? [env.VERCEL_PROJECT_PRODUCTION_URL, "portal.flinkvpn.com", "web.flinkvpn.com"]
        : [];
    const allowedHosts = new Set(configuredHosts.map(normalizedHost).filter(Boolean));

    if (!requestHost || !allowedHosts.has(requestHost)) {
      sendJson(res, 404, { error: "portal_proxy_unavailable" });
      return;
    }

    if (readHeader(req, "sec-fetch-site") !== "same-origin") {
      sendJson(res, 403, { error: "preview_origin_rejected" });
      return;
    }

    const browserOrigin = readHeader(req, "origin");
    if (browserOrigin !== undefined && browserOrigin !== "https://" + requestHost) {
      sendJson(res, 403, { error: "preview_origin_rejected" });
      return;
    }
    if (browserOrigin === undefined && !["GET", "HEAD"].includes(method)) {
      sendJson(res, 403, { error: "preview_origin_required" });
      return;
    }

    const bff = resolveBffRequestUrl(req?.url, requestHost);
    let resolved;
    let cookie = { cookie: undefined };
    let sessionContext;
    let bffAuthorization;
    let bffIdempotencyKey;
    if (bff) {
      if (bff.error) {
        sendJson(res, 400, { error: bff.error });
        return;
      }
      if (bff.surface === "read" && method !== "GET") {
        sendJson(res, 405, { error: "method_not_allowed" }, { Allow: "GET" });
        return;
      }
      const giftcardMyGifts = bff.surface === "write"
        && bff.pathname === GIFT_MY_GIFTS_BFF_PATH;
      if (giftcardMyGifts && method !== "GET") {
        sendJson(res, 405, { error: "method_not_allowed" }, { Allow: "GET" });
        return;
      }
      if (bff.surface === "write" && method !== "POST" && !giftcardMyGifts) {
        sendJson(res, 405, { error: "method_not_allowed" }, { Allow: "POST" });
        return;
      }
      if (bff.surface === "read"
        && !BFF_READABLE_PATHS.some((pattern) => pattern.test(bff.pathname))) {
        sendJson(res, 404, { error: "preview_endpoint_not_enabled" });
        return;
      }
      if (bff.surface === "write" && !giftcardMyGifts
        && !BFF_WRITE_PATHS.has(bff.pathname)
        && !BFF_WRITE_PATH_PATTERNS.some((pattern) => pattern.test(bff.pathname))) {
        sendJson(res, 403, { error: "portal_write_not_enabled" });
        return;
      }
      // Gift card face-value preview is the one unauthenticated BFF
      // write: the Worker applies its write gate, per-IP limiter and
      // generic anti-enumeration errors itself, so no Bearer or
      // Idempotency-Key is required here and none is forwarded (a
      // signed-in visitor's token must not ride along either).
      const giftcardPreview = bff.pathname === "/api/write/v1/giftcard/preview";
      if (!giftcardPreview) {
        bffAuthorization = readHeader(req, "authorization");
        if (!bffAuthorization || !/^Bearer [A-Za-z0-9._~+/=-]+$/u.test(bffAuthorization)) {
          sendJson(res, 401, { error: "bearer_token_required" });
          return;
        }
      }
      const assistantChat = bff.pathname === ASSISTANT_BFF_PATH;
      if (bff.surface === "write" && method === "POST" && !giftcardPreview && !assistantChat) {
        bffIdempotencyKey = readHeader(req, "idempotency-key");
        if (!bffIdempotencyKey || !/^[A-Za-z0-9._:-]{16,128}$/u.test(bffIdempotencyKey)) {
          sendJson(res, 400, { error: "idempotency_key_required" });
          return;
        }
      }
      resolved = bff;
    } else {
      if (readHeader(req, "x-portal-request") !== "browser-v1") {
        sendJson(res, 403, { error: "portal_browser_request_required" });
        return;
      }
      if (readHeader(req, "x-portal-session") !== undefined || readHeader(req, "authorization") !== undefined) {
        sendJson(res, 400, { error: "unsupported_session_transport" });
        return;
      }

      resolved = resolvePortalRequestUrl(req?.url, requestHost);
      if (resolved.error) {
        sendJson(res, 400, { error: resolved.error });
        return;
      }

      if (method === "GET") {
        if (!isAllowedRead(resolved.pathname)) {
          sendJson(res, 404, { error: "preview_endpoint_not_enabled" });
          return;
        }
      } else if (method === "POST") {
        if (!ALLOWED_POST_PATHS.has(resolved.pathname)) {
          sendJson(res, 403, { error: "portal_write_not_enabled" });
          return;
        }
      } else {
        sendJson(res, 405, { error: "method_not_allowed" }, { Allow: "GET, POST" });
        return;
      }

      cookie = readPortalCookie(readHeader(req, "cookie"));
      if (cookie.error) {
        sendJson(res, 400, { error: cookie.error });
        return;
      }

      sessionContext = readHeader(req, "x-portal-session-context");
      if (sessionContext !== undefined && !PORTAL_CONTEXT_PATTERN.test(sessionContext)) {
        sendJson(res, 400, { error: "invalid_portal_session_context" });
        return;
      }
    }

    const isAssistantBff = Boolean(bff) && resolved.pathname === ASSISTANT_BFF_PATH;
    const isGiftEmailBff = Boolean(bff) && resolved.pathname === GIFT_EMAIL_BFF_PATH;
    const isGiftcardPurchaseBff = Boolean(bff)
      && (resolved.pathname === GIFT_PURCHASE_BFF_PATH
        || resolved.pathname === GIFT_MY_GIFTS_BFF_PATH
        || GIFT_REISSUE_BFF_PATH.test(resolved.pathname));
    const isSupportBff = Boolean(bff)
      && (SUPPORT_READ_PATH.test(resolved.pathname)
        || SUPPORT_WRITE_PATH.test(resolved.pathname));
    const isNotificationsBff = Boolean(bff)
      && (NOTIFICATIONS_READ_PATH.test(resolved.pathname)
        || NOTIFICATIONS_WRITE_PATH.test(resolved.pathname));
    const isAdsConsentBff = Boolean(bff) && resolved.pathname === ADS_CONSENT_BFF_PATH;
    const effectiveUpstreamOrigin = isSupportBff || isAssistantBff || isGiftEmailBff
      || isGiftcardPurchaseBff || isAdsConsentBff || isNotificationsBff
      ? SUPPORT_RELAY_ORIGIN : upstreamOrigin;
    const upstreamPathname = isAssistantBff
      ? "/api/me/support-assistant/respond"
      : isSupportBff
        ? resolved.pathname.replace(/^\/api\/(?:read|write)\/v1\/me\/support-requests/u, "/api/me/support-requests")
        : isNotificationsBff
          ? resolved.pathname.replace(/^\/api\/(?:read|write)\/v1\/me\/notifications/u, "/api/me/notifications")
          : resolved.pathname;
    const upstreamUrl = new URL(upstreamPathname, effectiveUpstreamOrigin);
    upstreamUrl.search = resolved.query.toString();

    // Server-side relay ingress injection (see SUPPORT_RELAY_ORIGIN
    // note): read surface uses the read key, write surfaces
    // (support writes + assistant chat) use the write key, mirroring
    // the BWH portal read/write proxies. Fail closed when the env
    // value is missing or blank; never fall back to any
    // browser-supplied header.
    let relayIngressKey;
    if (isSupportBff || isAssistantBff || isGiftEmailBff || isGiftcardPurchaseBff
      || isAdsConsentBff || isNotificationsBff) {
      relayIngressKey = SUPPORT_READ_PATH.test(resolved.pathname)
        || NOTIFICATIONS_READ_PATH.test(resolved.pathname)
        ? env.PORTAL_READ_RELAY_INGRESS_KEY
        : env.PORTAL_WRITE_RELAY_INGRESS_KEY;
      if (typeof relayIngressKey !== "string" || !relayIngressKey.trim()) {
        sendJson(res, 503, { error: "portal_relay_not_configured" });
        return;
      }
    }

    const headers = new Headers({
      Accept: isAssistantBff
        ? "text/event-stream"
        : readHeader(req, "accept") || "application/json",
      Origin: effectiveUpstreamOrigin,
      "Sec-Fetch-Site": "same-origin",
      "X-Portal-Request": "browser-v1",
    });
    if (sessionContext) headers.set("X-Portal-Session-Context", sessionContext);
    if (cookie.cookie) headers.set("Cookie", cookie.cookie);
    if (bffAuthorization) headers.set("Authorization", bffAuthorization);
    if (bffIdempotencyKey) headers.set("Idempotency-Key", bffIdempotencyKey);
    if (relayIngressKey) headers.set("X-Flylink-Ingress-Key", relayIngressKey);

    let body;
    if (method === "POST") {
      const parsedBody = requestBody(req, readHeader(req, "content-type"));
      if (parsedBody.error) {
        sendJson(res, parsedBody.status, { error: parsedBody.error });
        return;
      }
      body = parsedBody.body;
      headers.set("Content-Type", "application/json");
    }

    const realIp = readHeader(req, "x-real-ip");
    if (realIp && isIP(realIp) !== 0) {
      headers.set("X-Real-IP", realIp);
      headers.set("X-Forwarded-For", realIp);
    }

    let upstream;
    try {
      upstream = await fetchImpl(upstreamUrl, {
        method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(
          isAssistantBff ? ASSISTANT_UPSTREAM_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS),
      });
    } catch {
      sendJson(res, 502, { error: "portal_upstream_unavailable" });
      return;
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      sendJson(res, 502, { error: "portal_upstream_redirect_blocked" });
      return;
    }

    if (isAssistantBff
        && (upstream.headers.get("content-type") || "").includes("text/event-stream")
        && upstream.body
        && typeof upstream.body.getReader === "function"
        && typeof res.write === "function") {
      // Stream SSE chunks as they arrive; never buffer the whole
      // assistant reply (that would defeat streaming and risk the
      // response-size cap). Headers mirror the buffered path.
      res.statusCode = upstream.status;
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("Vary", "Cookie, Origin");
      res.setHeader("Content-Type", upstream.headers.get("content-type"));
      res.setHeader("X-Accel-Buffering", "no");
      const reader = upstream.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) res.write(Buffer.from(value));
        }
      } catch {
        // Upstream stream broke mid-reply; end what we have. The
        // client treats a truncated stream as a failed reply.
      } finally {
        res.end();
      }
      return;
    }

    let responseBody;
    try {
      responseBody = Buffer.from(await upstream.arrayBuffer());
    } catch {
      sendJson(res, 502, { error: "portal_upstream_response_invalid" });
      return;
    }
    if (responseBody.byteLength > MAX_RESPONSE_BODY_BYTES) {
      sendJson(res, 502, { error: "portal_upstream_response_too_large" });
      return;
    }

    res.statusCode = upstream.status;
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Vary", "Cookie, Origin");
    const contentType = upstream.headers.get("content-type");
    if (contentType) res.setHeader("Content-Type", contentType);
    const retryAfter = upstream.headers.get("retry-after");
    if (retryAfter) res.setHeader("Retry-After", retryAfter);

    const setCookies = getSetCookies(upstream.headers).filter((value) =>
      typeof value === "string" && value.startsWith(PORTAL_COOKIE_NAME + "="),
    );
    if (setCookies.length) res.setHeader("Set-Cookie", setCookies);
    res.end(responseBody);
  };
}

export default createPortalApiProxyHandler();

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "64kb",
    },
  },
};
