import { createPortalBrowserFetch } from "../portal-browser-session";
import {
  resolveGiftcardTheme,
  type PortalGiftcardThemeSnapshot,
} from "./giftcard-theme";

export type { PortalGiftcardThemeSnapshot } from "./giftcard-theme";

// Gift card redemption (batch 4 Web entry). The browser posts to the
// same-origin portal path; in Cognito mode the gate fetch in
// user-portal-http.ts maps it to the BFF write surface
// (/api/write/v1/me/giftcard/redeem -> Worker POST
// /v1/me/giftcard/redeem). The Worker write gate is default-off: while
// it is off the redeem call answers 503 and the UI shows the feature as
// not yet enabled. A code failure is deliberately generic (400
// giftcard_code_invalid) so the page never leaks whether a code exists,
// was used, expired, or belongs to another audience. Face-value preview
// is unauthenticated (POST /api/write/v1/giftcard/preview -> Worker
// POST /v1/giftcard/preview, same write gate + per-IP limiter).

export const GIFTCARD_CODE_PATTERN = /^[A-Za-z0-9_-]{32}$/u;

export type PortalGiftcardCoinsUsage = {
  issuedUnits: number;
  availableUnits: number;
  expiresAt: string;
};

export type PortalGiftcardSubscriptionUsage = {
  plan: string;
  status: string;
  validFrom: string;
  validUntil: string;
};

export type PortalGiftcardRedemption = {
  redemptionRef: string;
  /** Only "credited" (200) confirms credit. A 202 may also need manual review. */
  status: string;
  kind: "coins" | "subscription" | null;
  title: string | null;
  creditedAt: string | null;
  replayed: boolean;
  /** Coins cards only, once credited. */
  amountUnits: number | null;
  coinsUsage: PortalGiftcardCoinsUsage | null;
  subscriptionUsage: PortalGiftcardSubscriptionUsage | null;
  /** Batch theme snapshot from the response; default theme when absent/unknown. */
  theme: PortalGiftcardThemeSnapshot;
};

export type PortalGiftcardRequest = { sessionRef: string; code: string; signal?: AbortSignal };

/** Unauthenticated face-value preview (POST /api/write/v1/giftcard/preview). */
export type PortalGiftcardPreview = {
  kind: "coins" | "subscription";
  audience: string;
  title: string;
  claimEndAt: string;
  amountUnits: number | null;
  expiryDays: number | null;
  plan: string | null;
  monthlyTrafficGb: number | null;
  durationDays: number | null;
  /** Batch theme snapshot when the preview carries one; default otherwise. */
  theme: PortalGiftcardThemeSnapshot;
};

export type PortalGiftcardGiftEmailRequest = {
  sessionRef: string;
  code: string;
  email: string;
  message?: string;
  signal?: AbortSignal;
};

// Mall purchase (2026-12-14). The buyer pays with purchased (paid)
// Coins only — bonus/reward Coins cannot buy a gift card — and the
// buyer can never redeem their own card; the recipient claims within
// the claim window (claimEndAt, 90 days from purchase). The caller
// supplies the Idempotency-Key so a retry of the same confirm (after
// a timeout or a double click) replays the original purchase instead
// of charging twice; when omitted the client mints one per call.
export type PortalGiftcardPurchaseRequest = {
  sessionRef: string;
  offerRef: string;
  /** Backend snapshot theme id; only registered appearances may buy. */
  themeId: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
};

export type PortalGiftcardPurchase = {
  purchaseRef: string;
  offerRef: string;
  priceCoins: number;
  /** Claim code; whoever holds the claim link can claim. */
  code: string;
  claimEndAt: string;
  themeId: string | null;
  status: string;
  replayed: boolean;
};

export type PortalGiftcardMyGift = {
  purchaseRef: string;
  offerRef: string;
  title: string;
  priceCoins: number;
  themeId: string | null;
  status: string;
  claimEndAt: string;
  createdAt: string;
  claimedAt: string | null;
};

export type PortalGiftcardMyGifts = {
  items: PortalGiftcardMyGift[];
  stats: { sent: number; pending: number; claimed: number };
};

export type PortalGiftcardReissueRequest = {
  sessionRef: string;
  purchaseRef: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
};

/** Reissued claim link material; the previous link stops working. */
export type PortalGiftcardReissue = {
  purchaseRef: string;
  code: string;
  claimEndAt: string;
  status: string;
};

export type PortalGiftcardClient = {
  redeem(input: PortalGiftcardRequest): Promise<PortalGiftcardRedemption>;
  /**
   * Email a held card's claim link to a friend (optional delivery
   * channel; whoever holds the link can claim, the address never
   * restricts claiming). Resolves only when the Worker confirms the
   * provider accepted the mail; an unconfigured provider answers
   * 503 email_not_configured and this throws that code honestly.
   */
  giftEmail?(input: PortalGiftcardGiftEmailRequest): Promise<{ sent: true }>;
  previewFace?(code: string, signal?: AbortSignal): Promise<PortalGiftcardPreview>;
  /** Buy a gift card with paid Coins (POST /api/portal/giftcard/purchase). */
  purchase?(input: PortalGiftcardPurchaseRequest): Promise<PortalGiftcardPurchase>;
  /** Sent gifts + stats (GET /api/portal/giftcard/my-gifts). */
  myGifts?(input: { sessionRef: string; signal?: AbortSignal }): Promise<PortalGiftcardMyGifts>;
  /** Mint a fresh claim link; the old one is invalidated. */
  reissue?(input: PortalGiftcardReissueRequest): Promise<PortalGiftcardReissue>;
};

export type PortalGiftcardErrorCode =
  | "invalid_code"
  | "insufficient_paid_coins"
  | "offer_unavailable"
  | "gift_not_found"
  | "invalid_email"
  | "email_not_configured"
  | "email_send_failed"
  | "rate_limited"
  | "not_enabled"
  | "invalid_session"
  | "request_failed"
  | "request_aborted";

export class PortalGiftcardClientError extends Error {
  readonly code: PortalGiftcardErrorCode;
  readonly retryable: boolean;
  readonly retryAfterSeconds: number | null;

  constructor(code: PortalGiftcardErrorCode, retryable: boolean, retryAfterSeconds: number | null = null) {
    super("Portal gift card request failed.");
    this.name = "PortalGiftcardClientError";
    this.code = code;
    this.retryable = retryable;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 65_536;
const SESSION_REFERENCE = /^[a-z][a-z0-9_]{2,95}$/u;
const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

function failed(): never {
  throw new PortalGiftcardClientError("request_failed", true);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

function units(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) return failed();
  return value as number;
}

function timestamp(value: unknown): string {
  if (typeof value !== "string" || !UTC_TIMESTAMP.test(value)
      || !Number.isFinite(Date.parse(value))
      || new Date(value).toISOString() !== value) return failed();
  return value;
}

function coinsUsage(value: unknown): PortalGiftcardCoinsUsage | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) return failed();
  return {
    issuedUnits: units(value.issuedUnits),
    availableUnits: units(value.availableUnits),
    expiresAt: timestamp(value.expiresAt),
  };
}

function subscriptionUsage(value: unknown): PortalGiftcardSubscriptionUsage | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) return failed();
  if (typeof value.plan !== "string" || !value.plan || value.plan.length > 128
      || typeof value.status !== "string" || !value.status || value.status.length > 64) {
    return failed();
  }
  return {
    plan: value.plan,
    status: value.status,
    validFrom: timestamp(value.validFrom),
    validUntil: timestamp(value.validUntil),
  };
}

function redemptionProjection(body: unknown, httpStatus: number): PortalGiftcardRedemption {
  if (!isRecord(body) || !isRecord(body.redemption)) return failed();
  const raw = body.redemption;
  if (typeof raw.redemptionRef !== "string" || !REFERENCE.test(raw.redemptionRef)
      || typeof raw.status !== "string" || !raw.status || raw.status.length > 64
      || (raw.kind !== "coins" && raw.kind !== "subscription" && raw.kind !== null)
      || (raw.title !== null && (typeof raw.title !== "string" || raw.title.length > 200))
      || typeof raw.replayed !== "boolean") {
    return failed();
  }
  // The status code and the redemption status must agree: 200 is a
  // credited redemption, 202 is any non-credited result. Anything
  // else is not a shape this client can present as success.
  if ((httpStatus === 200) !== (raw.status === "credited")) return failed();
  const credited = raw.status === "credited";
  return {
    redemptionRef: raw.redemptionRef,
    status: raw.status,
    kind: raw.kind,
    title: raw.title as string | null,
    creditedAt: raw.creditedAt === null || raw.creditedAt === undefined
      ? null : timestamp(raw.creditedAt),
    replayed: raw.replayed,
    amountUnits: credited && raw.kind === "coins" ? units(raw.amountUnits) : null,
    coinsUsage: credited && raw.kind === "coins" ? coinsUsage(raw.usage) : null,
    subscriptionUsage: credited && raw.kind === "subscription"
      ? subscriptionUsage(raw.usage) : null,
    // Theme snapshot may ride flat on the redemption, under
    // `snapshot`, or at the top level; unknown/missing -> default.
    theme: resolveGiftcardTheme(body),
  };
}

function errorCodeOf(body: unknown): string | null {
  if (!isRecord(body)) return null;
  const error = body.error;
  if (typeof error === "string") return error;
  if (isRecord(error) && typeof error.code === "string") return error.code;
  return null;
}

const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{16,128}$/u;
const PURCHASE_REFERENCE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;

/** ISO timestamp, normalized; the purchase surface may omit millis. */
function isoTimestamp(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 64) return failed();
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return failed();
  return new Date(parsed).toISOString();
}

function optionalIsoTimestamp(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return isoTimestamp(value);
}

function shortString(value: unknown, max = 200): string {
  if (typeof value !== "string" || !value || value.length > max) return failed();
  return value;
}

function purchaseProjection(body: unknown): PortalGiftcardPurchase {
  if (!isRecord(body) || !isRecord(body.purchase)) return failed();
  const raw = body.purchase;
  if (typeof raw.purchaseRef !== "string" || !PURCHASE_REFERENCE.test(raw.purchaseRef)
      || typeof raw.code !== "string" || !GIFTCARD_CODE_PATTERN.test(raw.code)) {
    return failed();
  }
  return {
    purchaseRef: raw.purchaseRef,
    offerRef: shortString(raw.offerRef, 128),
    priceCoins: units(raw.priceCoins),
    code: raw.code,
    claimEndAt: isoTimestamp(raw.claimEndAt),
    themeId: raw.themeId === null || raw.themeId === undefined
      ? null : shortString(raw.themeId, 64),
    status: shortString(raw.status, 64),
    replayed: raw.replayed === true,
  };
}

function myGiftsProjection(body: unknown): PortalGiftcardMyGifts {
  if (!isRecord(body) || !Array.isArray(body.items) || body.items.length > 500
      || !isRecord(body.stats)) return failed();
  const items = body.items.map((entry) => {
    if (!isRecord(entry)
        || typeof entry.purchaseRef !== "string"
        || !PURCHASE_REFERENCE.test(entry.purchaseRef)) return failed();
    return {
      purchaseRef: entry.purchaseRef,
      offerRef: shortString(entry.offerRef, 128),
      title: shortString(entry.title),
      priceCoins: units(entry.priceCoins),
      themeId: entry.themeId === null || entry.themeId === undefined
        ? null : shortString(entry.themeId, 64),
      status: shortString(entry.status, 64),
      claimEndAt: isoTimestamp(entry.claimEndAt),
      createdAt: isoTimestamp(entry.createdAt),
      claimedAt: optionalIsoTimestamp(entry.claimedAt),
    };
  });
  return {
    items,
    stats: {
      sent: units(body.stats.sent),
      pending: units(body.stats.pending),
      claimed: units(body.stats.claimed),
    },
  };
}

function reissueProjection(body: unknown): PortalGiftcardReissue {
  if (!isRecord(body) || !isRecord(body.purchase)) return failed();
  const raw = body.purchase;
  if (typeof raw.purchaseRef !== "string" || !PURCHASE_REFERENCE.test(raw.purchaseRef)
      || typeof raw.code !== "string" || !GIFTCARD_CODE_PATTERN.test(raw.code)) {
    return failed();
  }
  return {
    purchaseRef: raw.purchaseRef,
    code: raw.code,
    claimEndAt: isoTimestamp(raw.claimEndAt),
    status: shortString(raw.status, 64),
  };
}

export function createPortalGiftcardClient(options: {
  fetchFn?: typeof fetch;
  /** Unauthenticated transport for the public preview, including after sign-in. */
  previewFetch?: typeof fetch;
} = {}): PortalGiftcardClient {
  // Same transport as the referral client: cookie/legacy-session fetch
  // wrapper (no-store, redirect rejection); in Cognito mode the gate
  // fetch intercepts the mapped write before any network call.
  const fetchFn = createPortalBrowserFetch(options.fetchFn ?? fetch);
  const previewFetch = options.previewFetch ?? options.fetchFn ?? fetch;

  async function redeem(input: PortalGiftcardRequest): Promise<PortalGiftcardRedemption> {
    if (!input || typeof input.sessionRef !== "string"
        || input.sessionRef.trim() !== input.sessionRef
        || !SESSION_REFERENCE.test(input.sessionRef)
        || typeof input.code !== "string"
        || !GIFTCARD_CODE_PATTERN.test(input.code.trim())
        || (input.signal !== undefined && !(input.signal instanceof AbortSignal))) {
      // A malformed code never reaches the network; it is presented
      // exactly like a server-side generic rejection.
      throw new PortalGiftcardClientError("invalid_code", false);
    }
    const caller = input.signal;
    if (caller?.aborted) throw new PortalGiftcardClientError("request_aborted", false);
    const controller = new AbortController();
    const abort = () => controller.abort();
    caller?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchFn("/api/portal/giftcard/redeem", {
        method: "POST",
        headers: new Headers({
          "X-Portal-Session": input.sessionRef,
          Accept: "application/json",
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({ code: input.code.trim(), channel: "web" }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        throw new PortalGiftcardClientError(
          caller?.aborted ? "request_aborted" : "request_failed", !caller?.aborted);
      }
      if (response.redirected || !Number.isSafeInteger(response.status)
          || response.status < 100 || response.status > 599) return failed();
      const text = await response.text();
      if (typeof text !== "string" || text.length > MAX_RESPONSE_BYTES
          || new TextEncoder().encode(text).length > MAX_RESPONSE_BYTES) return failed();
      let body: unknown = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
      if (response.status === 200 || response.status === 202) {
        return redemptionProjection(body, response.status);
      }
      const code = errorCodeOf(body);
      if (response.status === 400 && code === "giftcard_code_invalid") {
        throw new PortalGiftcardClientError("invalid_code", false);
      }
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after"));
        throw new PortalGiftcardClientError(
          "rate_limited", true,
          Number.isSafeInteger(retryAfter) && retryAfter > 0 && retryAfter <= 3600
            ? retryAfter : null);
      }
      // 503 = Worker write gate off (feature not enabled yet). 403
      // portal_write_not_enabled = the legacy (non-Cognito) proxy has no
      // gift card write surface. 404 not_found = the BFF write proxy has
      // no gift card relay route yet (main-repo follow-up; the Worker
      // route itself is merged behind the default-off gate). All three
      // present as "not enabled", never as a code problem.
      if (response.status === 503
          || (response.status === 403 && code === "portal_write_not_enabled")
          || (response.status === 404 && code === "not_found")) {
        throw new PortalGiftcardClientError("not_enabled", false);
      }
      if (response.status === 401) {
        throw new PortalGiftcardClientError("invalid_session", false);
      }
      return failed();
    } catch (error) {
      if (caller?.aborted) throw new PortalGiftcardClientError("request_aborted", false);
      if (error instanceof PortalGiftcardClientError) throw error;
      return failed();
    } finally {
      clearTimeout(timeout);
      caller?.removeEventListener("abort", abort);
    }
  }

  async function previewFace(code: string, signal?: AbortSignal): Promise<PortalGiftcardPreview> {
    if (typeof code !== "string" || !GIFTCARD_CODE_PATTERN.test(code.trim())
        || (signal !== undefined && !(signal instanceof AbortSignal))) {
      throw new PortalGiftcardClientError("invalid_code", false);
    }
    if (signal?.aborted) throw new PortalGiftcardClientError("request_aborted", false);
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS);
    try {
      // Unauthenticated BFF write surface: no session header, no Bearer,
      // no cookies. The Worker gate + per-IP limiter + generic errors
      // guard this endpoint; the page shows the generic face on any
      // failure so preview never leaks whether a code exists.
      const response = await previewFetch("/api/write/v1/giftcard/preview", {
        method: "POST",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        headers: new Headers({
          Accept: "application/json",
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({ code: code.trim() }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        throw new PortalGiftcardClientError(
          signal?.aborted ? "request_aborted" : "request_failed", !signal?.aborted);
      }
      if (response.redirected || !Number.isSafeInteger(response.status)
          || response.status < 100 || response.status > 599) return failed();
      const text = await response.text();
      if (typeof text !== "string" || text.length > MAX_RESPONSE_BYTES
          || new TextEncoder().encode(text).length > MAX_RESPONSE_BYTES) return failed();
      let body: unknown = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
      if (response.status === 200) {
        if (!isRecord(body) || !isRecord(body.preview)) return failed();
        const raw = body.preview;
        if ((raw.kind !== "coins" && raw.kind !== "subscription")
            || typeof raw.audience !== "string" || !raw.audience || raw.audience.length > 64
            || typeof raw.title !== "string" || !raw.title || raw.title.length > 200) {
          return failed();
        }
        const optUnits = (value: unknown): number | null =>
          value === null || value === undefined ? null : units(value);
        return {
          kind: raw.kind,
          audience: raw.audience,
          title: raw.title,
          claimEndAt: timestamp(raw.claimEndAt),
          amountUnits: raw.kind === "coins" ? units(raw.amountUnits) : null,
          expiryDays: raw.kind === "coins" ? optUnits(raw.expiryDays) : null,
          plan: raw.kind === "subscription"
            ? (typeof raw.plan === "string" && raw.plan && raw.plan.length <= 128
              ? raw.plan : failed())
            : null,
          monthlyTrafficGb: raw.kind === "subscription" ? optUnits(raw.monthlyTrafficGb) : null,
          durationDays: raw.kind === "subscription" ? optUnits(raw.durationDays) : null,
          theme: resolveGiftcardTheme(body),
        };
      }
      const errorCode = errorCodeOf(body);
      if (response.status === 400 && errorCode === "giftcard_code_invalid") {
        throw new PortalGiftcardClientError("invalid_code", false);
      }
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after"));
        throw new PortalGiftcardClientError(
          "rate_limited", true,
          Number.isSafeInteger(retryAfter) && retryAfter > 0 && retryAfter <= 3600
            ? retryAfter : null);
      }
      if (response.status === 503) {
        throw new PortalGiftcardClientError("not_enabled", false);
      }
      return failed();
    } catch (error) {
      if (signal?.aborted) throw new PortalGiftcardClientError("request_aborted", false);
      if (error instanceof PortalGiftcardClientError) throw error;
      return failed();
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
    }
  }

  async function giftEmail(
    input: PortalGiftcardGiftEmailRequest,
  ): Promise<{ sent: true }> {
    const email = typeof input?.email === "string" ? input.email.trim() : "";
    const message = typeof input?.message === "string" ? input.message.trim() : "";
    if (!input || typeof input.sessionRef !== "string"
        || input.sessionRef.trim() !== input.sessionRef
        || !SESSION_REFERENCE.test(input.sessionRef)
        || typeof input.code !== "string"
        || !GIFTCARD_CODE_PATTERN.test(input.code.trim())
        || (input.signal !== undefined && !(input.signal instanceof AbortSignal))) {
      throw new PortalGiftcardClientError("invalid_code", false);
    }
    if (email.length < 3 || email.length > 254
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
      throw new PortalGiftcardClientError("invalid_email", false);
    }
    if (message.length > 200) {
      throw new PortalGiftcardClientError("request_failed", false);
    }
    const caller = input.signal;
    if (caller?.aborted) throw new PortalGiftcardClientError("request_aborted", false);
    const controller = new AbortController();
    const abort = () => controller.abort();
    caller?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchFn("/api/portal/giftcard/gift-email", {
        method: "POST",
        headers: new Headers({
          "X-Portal-Session": input.sessionRef,
          Accept: "application/json",
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({ code: input.code.trim(), email, message }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        throw new PortalGiftcardClientError(
          caller?.aborted ? "request_aborted" : "request_failed", !caller?.aborted);
      }
      if (response.redirected || !Number.isSafeInteger(response.status)
          || response.status < 100 || response.status > 599) return failed();
      const text = await response.text();
      if (typeof text !== "string" || text.length > MAX_RESPONSE_BYTES
          || new TextEncoder().encode(text).length > MAX_RESPONSE_BYTES) return failed();
      let body: unknown = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
      if (response.status === 200) {
        if (isRecord(body) && body.sent === true) return { sent: true };
        return failed();
      }
      const code = errorCodeOf(body);
      if (response.status === 400 && code === "invalid_email") {
        throw new PortalGiftcardClientError("invalid_email", false);
      }
      if (response.status === 400 && code === "giftcard_code_invalid") {
        throw new PortalGiftcardClientError("invalid_code", false);
      }
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after"));
        throw new PortalGiftcardClientError(
          "rate_limited", true,
          Number.isSafeInteger(retryAfter) && retryAfter > 0 && retryAfter <= 3600
            ? retryAfter : null);
      }
      // 503 email_not_configured: no mail provider configured yet.
      // Present honestly as "email sending not open", never as sent.
      if (response.status === 503 && code === "email_not_configured") {
        throw new PortalGiftcardClientError("email_not_configured", false);
      }
      if (response.status === 502 && code === "email_send_failed") {
        throw new PortalGiftcardClientError("email_send_failed", true);
      }
      if (response.status === 503
          || (response.status === 403 && code === "portal_write_not_enabled")
          || (response.status === 404 && code === "not_found")) {
        throw new PortalGiftcardClientError("not_enabled", false);
      }
      if (response.status === 401) {
        throw new PortalGiftcardClientError("invalid_session", false);
      }
      return failed();
    } catch (error) {
      if (caller?.aborted) throw new PortalGiftcardClientError("request_aborted", false);
      if (error instanceof PortalGiftcardClientError) throw error;
      return failed();
    } finally {
      clearTimeout(timeout);
      caller?.removeEventListener("abort", abort);
    }
  }

  // Shared transport for the purchase surface (purchase / my-gifts /
  // reissue), same bounds and error honesty as redeem/giftEmail.
  async function purchaseSurfaceRequest(input: {
    path: string;
    method: "GET" | "POST";
    sessionRef: string;
    body?: Record<string, string>;
    idempotencyKey?: string;
    signal?: AbortSignal;
  }): Promise<{ status: number; body: unknown; retryAfter: string | null }> {
    const caller = input.signal;
    if (caller?.aborted) throw new PortalGiftcardClientError("request_aborted", false);
    const controller = new AbortController();
    const abort = () => controller.abort();
    caller?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS);
    try {
      const headers = new Headers({
        "X-Portal-Session": input.sessionRef,
        Accept: "application/json",
      });
      if (input.method === "POST") headers.set("Content-Type", "application/json");
      if (input.idempotencyKey) headers.set("Idempotency-Key", input.idempotencyKey);
      const response = await fetchFn(input.path, {
        method: input.method,
        headers,
        body: input.method === "POST" ? JSON.stringify(input.body ?? {}) : undefined,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        throw new PortalGiftcardClientError(
          caller?.aborted ? "request_aborted" : "request_failed", !caller?.aborted);
      }
      if (response.redirected || !Number.isSafeInteger(response.status)
          || response.status < 100 || response.status > 599) return failed();
      const text = await response.text();
      if (typeof text !== "string" || text.length > MAX_RESPONSE_BYTES
          || new TextEncoder().encode(text).length > MAX_RESPONSE_BYTES) return failed();
      let body: unknown = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
      return { status: response.status, body, retryAfter: response.headers.get("retry-after") };
    } catch (error) {
      if (caller?.aborted) throw new PortalGiftcardClientError("request_aborted", false);
      if (error instanceof PortalGiftcardClientError) throw error;
      return failed();
    } finally {
      clearTimeout(timeout);
      caller?.removeEventListener("abort", abort);
    }
  }

  function throwPurchaseSurfaceError(status: number, body: unknown, retryAfter: string | null): never {
    const code = errorCodeOf(body);
    if (status === 402 && code === "insufficient_paid_coins") {
      throw new PortalGiftcardClientError("insufficient_paid_coins", false);
    }
    if (status === 400 && code === "offer_unavailable") {
      throw new PortalGiftcardClientError("offer_unavailable", false);
    }
    if (status === 404 && code === "gift_not_found") {
      throw new PortalGiftcardClientError("gift_not_found", false);
    }
    if (status === 429) {
      const seconds = Number(retryAfter);
      throw new PortalGiftcardClientError(
        "rate_limited", true,
        Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 3600 ? seconds : null);
    }
    // 503 = Worker write gate off; 403 portal_write_not_enabled = the
    // legacy proxy has no such write; 404 not_found = no BFF relay
    // route yet. All present as "not enabled", never as success.
    if (status === 503
        || (status === 403 && code === "portal_write_not_enabled")
        || (status === 404 && code === "not_found")) {
      throw new PortalGiftcardClientError("not_enabled", false);
    }
    if (status === 401) {
      throw new PortalGiftcardClientError("invalid_session", false);
    }
    return failed();
  }

  function validSession(sessionRef: unknown): sessionRef is string {
    return typeof sessionRef === "string"
      && sessionRef.trim() === sessionRef
      && SESSION_REFERENCE.test(sessionRef);
  }

  function resolveIdempotencyKey(value: string | undefined): string {
    if (value === undefined) return `giftcard-${crypto.randomUUID()}`;
    if (!IDEMPOTENCY_KEY.test(value)) {
      throw new PortalGiftcardClientError("request_failed", false);
    }
    return value;
  }

  async function purchase(
    input: PortalGiftcardPurchaseRequest,
  ): Promise<PortalGiftcardPurchase> {
    if (!input || !validSession(input.sessionRef)
        || typeof input.offerRef !== "string" || !input.offerRef
        || input.offerRef.length > 128 || input.offerRef.trim() !== input.offerRef
        || typeof input.themeId !== "string" || !input.themeId
        || input.themeId.length > 64 || input.themeId.trim() !== input.themeId
        || (input.signal !== undefined && !(input.signal instanceof AbortSignal))) {
      throw new PortalGiftcardClientError("offer_unavailable", false);
    }
    const { status, body, retryAfter } = await purchaseSurfaceRequest({
      path: "/api/portal/giftcard/purchase",
      method: "POST",
      sessionRef: input.sessionRef,
      body: { offerRef: input.offerRef, themeId: input.themeId },
      idempotencyKey: resolveIdempotencyKey(input.idempotencyKey),
      signal: input.signal,
    });
    if (status === 200 || status === 201) return purchaseProjection(body);
    return throwPurchaseSurfaceError(status, body, retryAfter);
  }

  async function myGifts(
    input: { sessionRef: string; signal?: AbortSignal },
  ): Promise<PortalGiftcardMyGifts> {
    if (!input || !validSession(input.sessionRef)
        || (input.signal !== undefined && !(input.signal instanceof AbortSignal))) {
      throw new PortalGiftcardClientError("invalid_session", false);
    }
    const { status, body, retryAfter } = await purchaseSurfaceRequest({
      path: "/api/portal/giftcard/my-gifts",
      method: "GET",
      sessionRef: input.sessionRef,
      signal: input.signal,
    });
    if (status === 200) return myGiftsProjection(body);
    return throwPurchaseSurfaceError(status, body, retryAfter);
  }

  async function reissue(
    input: PortalGiftcardReissueRequest,
  ): Promise<PortalGiftcardReissue> {
    if (!input || !validSession(input.sessionRef)
        || typeof input.purchaseRef !== "string"
        || !PURCHASE_REFERENCE.test(input.purchaseRef)
        || (input.signal !== undefined && !(input.signal instanceof AbortSignal))) {
      throw new PortalGiftcardClientError("gift_not_found", false);
    }
    const { status, body, retryAfter } = await purchaseSurfaceRequest({
      path: `/api/portal/giftcard/my-gifts/${input.purchaseRef}/reissue`,
      method: "POST",
      sessionRef: input.sessionRef,
      body: {},
      idempotencyKey: resolveIdempotencyKey(input.idempotencyKey),
      signal: input.signal,
    });
    if (status === 200 || status === 201) return reissueProjection(body);
    return throwPurchaseSurfaceError(status, body, retryAfter);
  }

  return { redeem, previewFace, giftEmail, purchase, myGifts, reissue };
}
