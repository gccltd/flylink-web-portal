import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createPortalApiProxyHandler } from "../api/portal-proxy.js";

const PREVIEW_HOST = "flylink-web-portal-pr-123-gccltd.vercel.app";
const PREVIEW_ORIGIN = "https://" + PREVIEW_HOST;
const SESSION_CONTEXT = "portalctx_" + "a".repeat(64);
const ENV = {
  VERCEL_ENV: "preview",
  VERCEL_URL: PREVIEW_HOST,
  VERCEL_BRANCH_URL: "flylink-web-portal-git-feat-preview-real-portal-api-proxy-gccltd.vercel.app",
  PORTAL_READ_RELAY_INGRESS_KEY: "synthetic-read-ingress-key",
  PORTAL_WRITE_RELAY_INGRESS_KEY: "synthetic-write-ingress-key",
};

function makeRequest({
  path,
  method = "GET",
  body,
  headers = {},
  query = {},
} = {}) {
  const params = new URLSearchParams({ __portal_path: path });
  for (const [key, value] of Object.entries(query)) params.append(key, String(value));
  return {
    method,
    url: "/api/portal-proxy?" + params.toString(),
    body,
    headers: {
      host: PREVIEW_HOST,
      origin: PREVIEW_ORIGIN,
      "sec-fetch-site": "same-origin",
      "x-portal-request": "browser-v1",
      ...headers,
    },
  };
}

function makeResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: undefined,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(body) {
      this.body = Buffer.isBuffer(body) ? body.toString("utf8") : String(body ?? "");
    },
  };
}

function upstreamResponse({ status = 200, body = { ok: true }, headers = {}, cookies = [] } = {}) {
  const values = new Map(Object.entries({ "content-type": "application/json; charset=utf-8", ...headers }).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    headers: {
      get(name) { return values.get(String(name).toLowerCase()) ?? null; },
      getSetCookie() { return cookies; },
    },
    async arrayBuffer() { return Buffer.from(JSON.stringify(body)); },
  };
}

test("preview GET proxies real Portal reads and preserves query, session context, and only the Portal cookie", async () => {
  let captured;
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return upstreamResponse({
        body: { ledger: [], page: 2 },
        headers: { "retry-after": "2" },
        cookies: [
          "__Host-PortalSession=rotated_token; Path=/; HttpOnly; Secure; SameSite=Lax",
          "unrelated=value; Path=/",
        ],
      });
    },
  });
  const req = makeRequest({
    path: "coins/wallet/ledger",
    query: { page: 2, limit: 20 },
    headers: {
      cookie: "vercel_sso=private; __Host-PortalSession=" + "a".repeat(43) + "; other=value",
      "x-portal-session-context": SESSION_CONTEXT,
      "x-real-ip": "203.0.113.8",
    },
  });
  const res = makeResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { ledger: [], page: 2 });
  assert.equal(captured.url, "https://portal.gccwebos.com/api/portal/coins/wallet/ledger?page=2&limit=20");
  assert.equal(captured.options.headers.get("origin"), "https://portal.gccwebos.com");
  assert.equal(captured.options.headers.get("sec-fetch-site"), "same-origin");
  assert.equal(captured.options.headers.get("x-portal-request"), "browser-v1");
  assert.equal(captured.options.headers.get("x-portal-session-context"), SESSION_CONTEXT);
  assert.equal(captured.options.headers.get("cookie"), "__Host-PortalSession=" + "a".repeat(43));
  assert.equal(captured.options.headers.get("x-forwarded-for"), "203.0.113.8");
  assert.equal(captured.options.redirect, "manual");
  assert.equal(res.headers["cache-control"], "private, no-store");
  assert.equal(res.headers["retry-after"], "2");
  assert.deepEqual(res.headers["set-cookie"], ["__Host-PortalSession=rotated_token; Path=/; HttpOnly; Secure; SameSite=Lax"]);
});

test("preview login POST forwards JSON but rewrites the upstream Origin to the trusted Portal origin", async () => {
  let captured;
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return upstreamResponse({ body: { challenge: { challengeRef: "challenge_1" } } });
    },
  });
  const req = makeRequest({
    path: "password/session",
    method: "POST",
    body: { accountId: "test@example.com", password: "not-a-real-secret" },
    headers: { "content-type": "application/json" },
  });
  const res = makeResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(captured.url, "https://portal.gccwebos.com/api/portal/password/session");
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.body, JSON.stringify(req.body));
  assert.equal(captured.options.headers.get("origin"), "https://portal.gccwebos.com");
});

test("read-only quote preview is allowed but purchase and recharge writes are blocked", async () => {
  let calls = 0;
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async () => {
      calls += 1;
      return upstreamResponse({ body: { quote: { amountUnits: 10 } } });
    },
  });

  const quoteRes = makeResponse();
  await handler(makeRequest({
    path: "commerce/checkout-preview",
    method: "POST",
    body: { offerRef: "offer_1" },
    headers: { "content-type": "application/json" },
  }), quoteRes);
  assert.equal(quoteRes.statusCode, 200);

  const purchaseRes = makeResponse();
  await handler(makeRequest({
    path: "commerce/orders",
    method: "POST",
    body: { offerRef: "offer_1" },
    headers: { "content-type": "application/json" },
  }), purchaseRes);
  assert.equal(purchaseRes.statusCode, 403);
  assert.deepEqual(JSON.parse(purchaseRes.body), { error: "portal_write_not_enabled" });

  const rechargeRes = makeResponse();
  await handler(makeRequest({
    path: "coins/recharge/orders",
    method: "POST",
    body: { offerRef: "recharge_1" },
    headers: { "content-type": "application/json" },
  }), rechargeRes);
  assert.equal(rechargeRes.statusCode, 403);
  assert.equal(calls, 1);

  const productionHost = "flylink-web-portal.vercel.app";
  const productionHandler = createPortalApiProxyHandler({
    env: { ...ENV, VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: productionHost },
    fetchImpl: async () => { calls += 1; return upstreamResponse(); },
  });
  const productionPurchaseRes = makeResponse();
  await productionHandler(makeRequest({
    path: "commerce/orders",
    method: "POST",
    body: { offerRef: "offer_1" },
    headers: {
      host: productionHost,
      origin: "https://" + productionHost,
      "content-type": "application/json",
    },
  }), productionPurchaseRes);
  assert.equal(productionPurchaseRes.statusCode, 403);
  assert.deepEqual(JSON.parse(productionPurchaseRes.body), { error: "portal_write_not_enabled" });
  assert.equal(calls, 1);
});

test("production proxy accepts only the stable project domain and Preview rejects it", async () => {
  const productionHost = "flylink-web-portal.vercel.app";
  let calls = 0;
  let capturedUrl;
  const productionHandler = createPortalApiProxyHandler({
    env: {
      ...ENV,
      VERCEL_ENV: "production",
      VERCEL_PROJECT_PRODUCTION_URL: productionHost,
    },
    fetchImpl: async (url) => {
      calls += 1;
      capturedUrl = String(url);
      return upstreamResponse({ body: { session: null } });
    },
  });

  const productionRes = makeResponse();
  await productionHandler(makeRequest({
    path: "browser-session",
    headers: { host: productionHost, origin: "https://" + productionHost },
  }), productionRes);
  assert.equal(productionRes.statusCode, 200);
  assert.equal(capturedUrl, "https://portal.gccwebos.com/api/portal/browser-session");
  assert.equal(calls, 1);

  const loginRes = makeResponse();
  await productionHandler(makeRequest({
    path: "password/session",
    method: "POST",
    body: { accountId: "test@example.com", password: "not-a-real-secret" },
    headers: {
      host: productionHost,
      origin: "https://" + productionHost,
      "content-type": "application/json",
    },
  }), loginRes);
  assert.equal(loginRes.statusCode, 200);
  assert.equal(calls, 2);

  for (const host of ["attacker.example", ENV.VERCEL_URL, ENV.VERCEL_BRANCH_URL]) {
    const rejected = makeResponse();
    await productionHandler(makeRequest({
      path: "browser-session",
      headers: { host, origin: "https://" + host },
    }), rejected);
    assert.equal(rejected.statusCode, 404);
  }

  const missingProductionHost = createPortalApiProxyHandler({
    env: { ...ENV, VERCEL_ENV: "production" },
    fetchImpl: async () => { calls += 1; return upstreamResponse(); },
  });
  const missingRes = makeResponse();
  await missingProductionHost(makeRequest({
    path: "browser-session",
    headers: { host: productionHost, origin: "https://" + productionHost },
  }), missingRes);
  assert.equal(missingRes.statusCode, 404);

  const previewHandler = createPortalApiProxyHandler({
    env: { ...ENV, VERCEL_PROJECT_PRODUCTION_URL: productionHost },
    fetchImpl: async () => { calls += 1; return upstreamResponse(); },
  });
  const productionHostOnPreview = makeResponse();
  await previewHandler(makeRequest({
    path: "browser-session",
    headers: { host: productionHost, origin: "https://" + productionHost },
  }), productionHostOnPreview);
  assert.equal(productionHostOnPreview.statusCode, 404);
  assert.equal(calls, 2);
});

test("cross-origin, non-browser, malformed session, and unapproved read requests fail closed", async () => {
  let calls = 0;
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async () => { calls += 1; return upstreamResponse(); },
  });

  const wrongOriginRes = makeResponse();
  await handler(makeRequest({ path: "browser-session", headers: { origin: "https://attacker.example" } }), wrongOriginRes);
  assert.equal(wrongOriginRes.statusCode, 403);

  const missingMarkerRes = makeResponse();
  await handler(makeRequest({ path: "browser-session", headers: { "x-portal-request": undefined } }), missingMarkerRes);
  assert.equal(missingMarkerRes.statusCode, 403);

  const badContextRes = makeResponse();
  await handler(makeRequest({ path: "browser-session", headers: { "x-portal-session-context": "not-a-context" } }), badContextRes);
  assert.equal(badContextRes.statusCode, 400);

  const unapprovedReadRes = makeResponse();
  await handler(makeRequest({ path: "commerce/orders/abc/subscription" }), unapprovedReadRes);
  assert.equal(unapprovedReadRes.statusCode, 404);
  assert.equal(calls, 0);
});

test("upstream redirects are not followed or exposed to the Preview browser", async () => {
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async () => upstreamResponse({ status: 302, headers: { location: "https://attacker.example" } }),
  });
  const res = makeResponse();
  await handler(makeRequest({ path: "browser-session" }), res);
  assert.equal(res.statusCode, 502);
  assert.deepEqual(JSON.parse(res.body), { error: "portal_upstream_redirect_blocked" });
  assert.equal(res.headers.location, undefined);
});

test("Vercel rewrite routes Portal API paths to the single protected proxy function", async () => {
  const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.deepEqual(config.rewrites.slice(0, 6), [
    { source: "/web/api/portal/:path*", destination: "/api/portal-proxy?__portal_path=:path*" },
    { source: "/web/api/read/:path*", destination: "/api/portal-proxy?__read_path=:path*" },
    { source: "/web/api/write/:path*", destination: "/api/portal-proxy?__write_path=:path*" },
    { source: "/api/portal/:path*", destination: "/api/portal-proxy?__portal_path=:path*" },
    { source: "/api/read/:path*", destination: "/api/portal-proxy?__read_path=:path*" },
    { source: "/api/write/:path*", destination: "/api/portal-proxy?__write_path=:path*" },
  ]);
});

test("Vercel rewrite capture is not forwarded: browser-session reaches upstream with no query string", async () => {
  // Regression: Vercel appends the rewrite capture as `path=<captured>` to
  // the proxy invocation, and the backend rejects any `?` in the raw URL
  // of browser-session bootstrap and logout with 403. The proxy must drop
  // that routing artifact instead of forwarding it.
  let captured;
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url) => {
      captured = String(url);
      return upstreamResponse({ body: { session: null } });
    },
  });

  const restoreRes = makeResponse();
  await handler(makeRequest({ path: "browser-session", query: { path: "browser-session" } }), restoreRes);
  assert.equal(restoreRes.statusCode, 200);
  assert.equal(captured, "https://portal.gccwebos.com/api/portal/browser-session");

  const logoutRes = makeResponse();
  await handler(makeRequest({
    path: "browser-session/logout",
    method: "POST",
    query: { path: "browser-session/logout" },
    body: {},
    headers: {
      "content-type": "application/json",
      "x-portal-session-context": SESSION_CONTEXT,
    },
  }), logoutRes);
  assert.equal(logoutRes.statusCode, 200);
  assert.equal(captured, "https://portal.gccwebos.com/api/portal/browser-session/logout");
});

test("only allowlisted query parameters reach upstream, per endpoint", async () => {
  let captured;
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url) => {
      captured = String(url);
      return upstreamResponse({ body: { ledger: [] } });
    },
  });

  const ledgerRes = makeResponse();
  await handler(makeRequest({
    path: "coins/wallet/ledger",
    query: { page: 2, limit: 20, path: "coins/wallet/ledger", injected: "no" },
  }), ledgerRes);
  assert.equal(ledgerRes.statusCode, 200);
  assert.equal(captured, "https://portal.gccwebos.com/api/portal/coins/wallet/ledger?page=2&limit=20");

  const currentRes = makeResponse();
  await handler(makeRequest({
    path: "access-requests/current",
    query: { portalUserRef: "user_1", path: "access-requests/current" },
  }), currentRes);
  assert.equal(currentRes.statusCode, 200);
  assert.equal(captured, "https://portal.gccwebos.com/api/portal/access-requests/current?portalUserRef=user_1");
});

function makeBffRequest({ surface, path, method = "GET", body, headers = {}, query = {} }) {
  const params = new URLSearchParams({ [`__${surface}_path`]: path });
  for (const [key, value] of Object.entries(query)) params.append(key, String(value));
  return {
    method,
    url: "/api/portal-proxy?" + params.toString(),
    body,
    headers: {
      host: PREVIEW_HOST,
      origin: PREVIEW_ORIGIN,
      "sec-fetch-site": "same-origin",
      authorization: "Bearer test-token",
      ...headers,
    },
  };
}

test("BFF read proxies with Bearer, cursor query, and no Portal cookie", async () => {
  let captured;
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return upstreamResponse({ body: { ledger: [] } });
    },
  });
  const res = makeResponse();
  await handler(makeBffRequest({
    surface: "read",
    path: "v1/me/wallet/ledger",
    query: { limit: 20, afterOccurredAt: "2026-12-09T00:00:00.000Z", afterEntryRef: "entry_1", bogus: "x" },
    headers: { cookie: "__Host-PortalSession=" + "a".repeat(43) },
  }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(
    captured.url,
    "https://portal.gccwebos.com/api/read/v1/me/wallet/ledger?limit=20&afterOccurredAt=2026-12-09T00%3A00%3A00.000Z&afterEntryRef=entry_1",
  );
  assert.equal(captured.options.headers.get("authorization"), "Bearer test-token");
  assert.equal(captured.options.headers.get("cookie"), null);
  assert.equal(captured.options.headers.get("x-flylink-ingress-key"), null);
});

test("BFF write proxies with Bearer and Idempotency-Key; unlisted write and missing key fail closed", async () => {
  let captured;
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return upstreamResponse({ body: { ok: true } });
    },
  });
  const res = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/checkout/quote",
    method: "POST",
    body: { offerRef: "offer_1" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "idem-key-1234567890",
    },
  }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(captured.url, "https://portal.gccwebos.com/api/write/v1/me/checkout/quote");
  assert.equal(captured.options.headers.get("authorization"), "Bearer test-token");
  assert.equal(captured.options.headers.get("idempotency-key"), "idem-key-1234567890");

  const blocked = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/checkout/refund",
    method: "POST",
    body: {},
    headers: {
      "content-type": "application/json",
      "idempotency-key": "idem-key-1234567890",
    },
  }), blocked);
  assert.equal(blocked.statusCode, 403);

  const noKey = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/checkout/quote",
    method: "POST",
    body: {},
    headers: { "content-type": "application/json" },
  }), noKey);
  assert.equal(noKey.statusCode, 400);
});

test("BFF gift card redeem write proxies; the legacy portal surface stays closed", async () => {
  let captured;
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return upstreamResponse({
        status: 503,
        body: { error: { code: "business_write_not_enabled", message: "giftcard writes are not enabled in this environment" } },
      });
    },
  });
  const res = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/giftcard/redeem",
    method: "POST",
    body: { code: "A".repeat(32), channel: "web" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "giftcard-1234567890abcdef",
    },
  }), res);
  // The proxy forwards; the Worker write gate (default off) answers 503.
  assert.equal(res.statusCode, 503);
  assert.equal(captured.url, "https://portal.gccwebos.com/api/write/v1/me/giftcard/redeem");

  const legacy = makeResponse();
  await handler(makeRequest({
    path: "giftcard/redeem",
    method: "POST",
    body: { code: "A".repeat(32), channel: "web" },
    headers: { "content-type": "application/json" },
  }), legacy);
  assert.equal(legacy.statusCode, 403);
  assert.deepEqual(JSON.parse(legacy.body), { error: "portal_write_not_enabled" });
});

test("support reads/writes forward to the relay user surface with server-injected ingress key", async () => {
  const captured = [];
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      return upstreamResponse({ body: { items: [], nextCursor: null, hasNext: false } });
    },
  });

  const listRes = makeResponse();
  await handler(makeBffRequest({
    surface: "read",
    path: "v1/me/support-requests",
    query: { limit: 20, cursor: "Y3Vyc29y", status: "OPEN", category: "other", q: "supt_abc", bogus: "x" },
    headers: { cookie: "__Host-PortalSession=" + "a".repeat(43) },
  }), listRes);
  assert.equal(listRes.statusCode, 200);
  // Support Center filters forward; unknown params are dropped.
  assert.equal(
    captured[0].url,
    "https://agent-control.flinkvpn.com/api/me/support-requests?limit=20&cursor=Y3Vyc29y&status=OPEN&category=other&q=supt_abc",
  );
  assert.equal(captured[0].options.headers.get("authorization"), "Bearer test-token");
  assert.equal(captured[0].options.headers.get("cookie"), null);
  assert.equal(captured[0].options.headers.get("x-flylink-ingress-key"), "synthetic-read-ingress-key");

  const detailRes = makeResponse();
  await handler(makeBffRequest({
    surface: "read",
    path: "v1/me/support-requests/supt_abc123_def456",
    query: { limit: 100 },
  }), detailRes);
  assert.equal(detailRes.statusCode, 200);
  assert.equal(
    captured[1].url,
    "https://agent-control.flinkvpn.com/api/me/support-requests/supt_abc123_def456?limit=100",
  );

  const createRes = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/support-requests",
    method: "POST",
    body: { category: "other", message: "需要帮助处理一下" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "support-1234567890abcdef",
    },
  }), createRes);
  assert.equal(createRes.statusCode, 200);
  assert.equal(captured[2].url, "https://agent-control.flinkvpn.com/api/me/support-requests");
  assert.equal(captured[2].options.headers.get("idempotency-key"), "support-1234567890abcdef");
  assert.equal(captured[2].options.headers.get("cookie"), null);
  assert.equal(captured[2].options.headers.get("x-flylink-ingress-key"), "synthetic-write-ingress-key");

  const replyRes = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/support-requests/supt_abc123_def456/messages",
    method: "POST",
    body: { message: "补充信息如下" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "support-1234567890abcdeg",
    },
  }), replyRes);
  assert.equal(replyRes.statusCode, 200);
  assert.equal(
    captured[3].url,
    "https://agent-control.flinkvpn.com/api/me/support-requests/supt_abc123_def456/messages",
  );

  // Unlisted support-shaped writes and a missing key fail closed locally.
  const blocked = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/support-requests/supt_abc123_def456/status",
    method: "POST",
    body: {},
    headers: {
      "content-type": "application/json",
      "idempotency-key": "support-1234567890abcdef",
    },
  }), blocked);
  assert.equal(blocked.statusCode, 403);

  const noKey = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/support-requests",
    method: "POST",
    body: { category: "other", message: "需要帮助处理一下" },
    headers: { "content-type": "application/json" },
  }), noKey);
  assert.equal(noKey.statusCode, 400);
  assert.equal(captured.length, 4);
});

test("notification reads/writes forward to the relay user surface with server-injected ingress key", async () => {
  const captured = [];
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      return upstreamResponse({ body: { notifications: [], nextCursor: null, unreadCount: 0 } });
    },
  });

  const listRes = makeResponse();
  await handler(makeBffRequest({
    surface: "read",
    path: "v1/me/notifications",
    query: { limit: 20, cursor: "Y3Vyc29y", platform: "web", bogus: "x" },
    headers: { cookie: "__Host-PortalSession=" + "a".repeat(43) },
  }), listRes);
  assert.equal(listRes.statusCode, 200);
  assert.equal(
    captured[0].url,
    "https://agent-control.flinkvpn.com/api/me/notifications?limit=20&cursor=Y3Vyc29y&platform=web",
  );
  assert.equal(captured[0].options.headers.get("cookie"), null);
  assert.equal(captured[0].options.headers.get("x-flylink-ingress-key"), "synthetic-read-ingress-key");

  const countRes = makeResponse();
  await handler(makeBffRequest({
    surface: "read",
    path: "v1/me/notifications/unread-count",
    query: { platform: "web" },
  }), countRes);
  assert.equal(countRes.statusCode, 200);
  assert.equal(
    captured[1].url,
    "https://agent-control.flinkvpn.com/api/me/notifications/unread-count?platform=web",
  );

  const readRes = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/notifications/ntf_1/read",
    method: "POST",
    body: { platform: "web" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "notifications-1234567890abcdef",
    },
  }), readRes);
  assert.equal(readRes.statusCode, 200);
  assert.equal(captured[2].url, "https://agent-control.flinkvpn.com/api/me/notifications/ntf_1/read");
  assert.equal(captured[2].options.headers.get("x-flylink-ingress-key"), "synthetic-write-ingress-key");
  // The platform view parameter forwards verbatim (read-all scope).
  assert.deepEqual(JSON.parse(captured[2].options.body), { platform: "web" });

  const allRes = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/notifications/read-all",
    method: "POST",
    body: { platform: "web" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "notifications-1234567890abcdeg",
    },
  }), allRes);
  assert.equal(allRes.statusCode, 200);
  assert.equal(captured[3].url, "https://agent-control.flinkvpn.com/api/me/notifications/read-all");
  assert.deepEqual(JSON.parse(captured[3].options.body), { platform: "web" });

  // Unlisted notification-shaped writes fail closed locally.
  const blocked = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/notifications/ntf_1/delete",
    method: "POST",
    body: {},
    headers: {
      "content-type": "application/json",
      "idempotency-key": "notifications-1234567890abcdef",
    },
  }), blocked);
  assert.equal(blocked.statusCode, 403);
  assert.equal(captured.length, 4);
});

test("BFF gift card preview proxies unauthenticated and forwards no Bearer/idempotency/cookie", async () => {
  const captured = [];
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      return upstreamResponse({
        body: { preview: { kind: "coins", title: "t", amountUnits: 500 } },
      });
    },
  });
  // No Bearer, no Idempotency-Key: preview still proxies (Worker gate,
  // per-IP limiter and generic errors guard it server-side).
  const res = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/giftcard/preview",
    method: "POST",
    body: { code: "A".repeat(32) },
    headers: {
      "content-type": "application/json",
      authorization: undefined,
      cookie: "__Host-PortalSession=" + "a".repeat(43),
    },
  }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(captured[0].url, "https://portal.gccwebos.com/api/write/v1/giftcard/preview");
  assert.equal(captured[0].options.headers.get("authorization"), null);
  assert.equal(captured[0].options.headers.get("idempotency-key"), null);
  assert.equal(captured[0].options.headers.get("cookie"), null);

  // A signed-in visitor's Bearer/idempotency must not ride along either.
  const signedIn = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/giftcard/preview",
    method: "POST",
    body: { code: "A".repeat(32) },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "giftcard-1234567890abcdef",
    },
  }), signedIn);
  assert.equal(signedIn.statusCode, 200);
  assert.equal(captured[1].options.headers.get("authorization"), null);
  assert.equal(captured[1].options.headers.get("idempotency-key"), null);
});

test("assistant chat forwards to relay without idempotency key and streams SSE through", async () => {
  const captured = [];
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('event: delta\ndata: {"text":"你好"}\n\n'));
          controller.enqueue(encoder.encode("event: done\ndata: {}\n\n"));
          controller.close();
        },
      });
      return {
        status: 200,
        headers: {
          get(name) {
            return String(name).toLowerCase() === "content-type"
              ? "text/event-stream; charset=utf-8" : null;
          },
          getSetCookie() { return []; },
        },
        body: stream,
        async arrayBuffer() { throw new Error("must not buffer SSE"); },
      };
    },
  });
  const chunks = [];
  const res = {
    statusCode: 0,
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    write(chunk) { chunks.push(Buffer.from(chunk).toString("utf8")); },
    end() { this.ended = true; },
  };
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/support-assistant/respond",
    method: "POST",
    body: { messages: [{ role: "user", text: "你好" }] },
    headers: { "content-type": "application/json", "x-flylink-ingress-key": "browser-forged-key" },
  }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(captured.length, 1);
  assert.equal(
    captured[0].url,
    "https://agent-control.flinkvpn.com/api/me/support-assistant/respond",
  );
  assert.equal(captured[0].options.headers.get("authorization"), "Bearer test-token");
  assert.equal(captured[0].options.headers.get("idempotency-key"), null);
  assert.equal(captured[0].options.headers.get("cookie"), null);
  assert.equal(captured[0].options.headers.get("accept"), "text/event-stream");
  // Server env key wins; the browser-supplied value never forwards.
  assert.equal(captured[0].options.headers.get("x-flylink-ingress-key"), "synthetic-write-ingress-key");
  assert.match(res.headers["content-type"], /text\/event-stream/);
  assert.equal(chunks.join(""), 'event: delta\ndata: {"text":"你好"}\n\nevent: done\ndata: {}\n\n');
  assert.equal(res.ended, true);

  // Unlisted assistant-shaped paths fail closed locally.
  const blocked = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/support-assistant/other",
    method: "POST",
    body: {},
    headers: { "content-type": "application/json" },
  }), blocked);
  assert.equal(blocked.statusCode, 403);
  assert.equal(captured.length, 1);
});

test("relay-bound surfaces fail closed 503 when the ingress env key is missing", async () => {
  let calls = 0;
  const { PORTAL_READ_RELAY_INGRESS_KEY, PORTAL_WRITE_RELAY_INGRESS_KEY, ...envWithoutIngress } = ENV;
  const handler = createPortalApiProxyHandler({
    env: envWithoutIngress,
    fetchImpl: async () => { calls += 1; return upstreamResponse(); },
  });

  const assistantRes = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/support-assistant/respond",
    method: "POST",
    body: { messages: [{ role: "user", text: "你好" }] },
    headers: { "content-type": "application/json", "x-flylink-ingress-key": "browser-forged-key" },
  }), assistantRes);
  assert.equal(assistantRes.statusCode, 503);
  assert.deepEqual(JSON.parse(assistantRes.body), { error: "portal_relay_not_configured" });

  const supportReadRes = makeResponse();
  await handler(makeBffRequest({
    surface: "read",
    path: "v1/me/support-requests",
  }), supportReadRes);
  assert.equal(supportReadRes.statusCode, 503);
  assert.equal(calls, 0);
});

test("giftcard gift-email forwards to the relay with server-injected ingress, bearer + idempotency", async () => {
  const captured = [];
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      return upstreamResponse({
        status: 503,
        body: { error: { code: "email_not_configured", message: "not configured" } },
      });
    },
  });
  const res = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/giftcard/gift-email",
    method: "POST",
    body: { code: "A".repeat(32), email: "friend@example.com", message: "hi" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "giftcard-synthetic-key-0001",
      "x-flylink-ingress-key": "browser-forged-key",
      cookie: "__Host-PortalSession=" + "a".repeat(43),
    },
  }), res);
  // Honest 503 from the Worker passes through; nothing pretends sent.
  assert.equal(res.statusCode, 503);
  assert.equal(JSON.parse(res.body).error.code, "email_not_configured");
  assert.equal(captured.length, 1);
  assert.equal(
    captured[0].url,
    "https://agent-control.flinkvpn.com/api/write/v1/me/giftcard/gift-email",
  );
  assert.match(captured[0].options.headers.get("authorization"), /^Bearer /);
  assert.equal(captured[0].options.headers.get("idempotency-key"), "giftcard-synthetic-key-0001");
  assert.equal(captured[0].options.headers.get("x-flylink-ingress-key"), "synthetic-write-ingress-key");
  assert.equal(captured[0].options.headers.get("cookie"), null);

  // Missing Bearer / idempotency fail closed locally, no upstream call.
  const noBearer = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/giftcard/gift-email",
    method: "POST",
    body: { code: "A".repeat(32), email: "friend@example.com", message: "" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "giftcard-synthetic-key-0001",
      authorization: undefined,
    },
  }), noBearer);
  assert.equal(noBearer.statusCode, 401);
  assert.equal(captured.length, 1);
});

test("giftcard purchase forwards to the relay with server-injected ingress, bearer and idempotency", async () => {
  const captured = [];
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      return upstreamResponse({
        status: 402,
        body: { error: { code: "insufficient_paid_coins" } },
      });
    },
  });
  const res = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/giftcard/purchase",
    method: "POST",
    body: { offerRef: "offer_30_100", themeId: "black-gold" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "giftcard-purchase-key-0001",
      "x-flylink-ingress-key": "browser-forged-key",
      cookie: "__Host-PortalSession=" + "a".repeat(43),
    },
  }), res);
  // Honest 402 passes through; nothing pretends purchased.
  assert.equal(res.statusCode, 402);
  assert.equal(JSON.parse(res.body).error.code, "insufficient_paid_coins");
  assert.equal(captured.length, 1);
  assert.equal(
    captured[0].url,
    "https://agent-control.flinkvpn.com/api/write/v1/me/giftcard/purchase",
  );
  assert.match(captured[0].options.headers.get("authorization"), /^Bearer /);
  assert.equal(captured[0].options.headers.get("idempotency-key"), "giftcard-purchase-key-0001");
  assert.equal(captured[0].options.headers.get("x-flylink-ingress-key"), "synthetic-write-ingress-key");
  assert.equal(captured[0].options.headers.get("cookie"), null);

  // Missing idempotency fails closed locally, no upstream call.
  const noKey = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/giftcard/purchase",
    method: "POST",
    body: { offerRef: "offer_30_100", themeId: "black-gold" },
    headers: { "content-type": "application/json" },
  }), noKey);
  assert.equal(noKey.statusCode, 400);
  assert.equal(captured.length, 1);
});

test("giftcard my-gifts GET forwards bearer only on the write surface; POST is 405", async () => {
  const captured = [];
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      return upstreamResponse({ body: { items: [], stats: { sent: 0, pending: 0, claimed: 0 } } });
    },
  });
  const res = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/giftcard/my-gifts",
    method: "GET",
    headers: { "x-flylink-ingress-key": "browser-forged-key" },
  }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(captured.length, 1);
  assert.equal(
    captured[0].url,
    "https://agent-control.flinkvpn.com/api/write/v1/me/giftcard/my-gifts",
  );
  assert.equal(captured[0].options.method, "GET");
  assert.match(captured[0].options.headers.get("authorization"), /^Bearer /);
  assert.equal(captured[0].options.headers.get("idempotency-key"), null);
  assert.equal(captured[0].options.headers.get("x-flylink-ingress-key"), "synthetic-write-ingress-key");
  assert.equal(captured[0].options.headers.get("cookie"), null);

  const post = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/giftcard/my-gifts",
    method: "POST",
    body: {},
    headers: {
      "content-type": "application/json",
      "idempotency-key": "giftcard-purchase-key-0001",
    },
  }), post);
  assert.equal(post.statusCode, 405);
  assert.equal(captured.length, 1);
});

test("giftcard reissue forwards to the relay; unlisted giftcard writes fail closed", async () => {
  const captured = [];
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      return upstreamResponse({ body: { purchase: { purchaseRef: "gcp_1" } } });
    },
  });
  const res = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/giftcard/my-gifts/gcp_1/reissue",
    method: "POST",
    body: {},
    headers: {
      "content-type": "application/json",
      "idempotency-key": "giftcard-reissue-key-00001",
    },
  }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(
    captured[0].url,
    "https://agent-control.flinkvpn.com/api/write/v1/me/giftcard/my-gifts/gcp_1/reissue",
  );
  assert.equal(captured[0].options.headers.get("x-flylink-ingress-key"), "synthetic-write-ingress-key");

  const blocked = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/giftcard/my-gifts/gcp_1/delete",
    method: "POST",
    body: {},
    headers: {
      "content-type": "application/json",
      "idempotency-key": "giftcard-reissue-key-00001",
    },
  }), blocked);
  assert.equal(blocked.statusCode, 403);
  assert.equal(captured.length, 1);
});

test("BFF ads-consent write forwards to the relay with server-injected ingress; missing key/env fail closed", async () => {
  const captured = [];
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      return upstreamResponse({
        body: {
          consent: {
            decision: "granted", adUserData: true,
            adPersonalization: false, updatedAt: 1798000000000,
          },
        },
      });
    },
  });
  const res = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/ads-consent",
    method: "POST",
    body: { decision: "granted" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "ads-consent-1234567890abcdef",
      "x-flylink-ingress-key": "browser-forged-key",
      cookie: "__Host-PortalSession=" + "a".repeat(43),
    },
  }), res);
  assert.equal(res.statusCode, 200);
  // Relay-bound like gift-email: the BWH portal write proxy does not
  // carry this route and answered 401 for signed-in users.
  assert.equal(
    captured[0].url,
    "https://agent-control.flinkvpn.com/api/write/v1/me/ads-consent",
  );
  assert.match(captured[0].options.headers.get("authorization"), /^Bearer \S+$/u);
  assert.equal(captured[0].options.headers.get("idempotency-key"), "ads-consent-1234567890abcdef");
  assert.deepEqual(JSON.parse(captured[0].options.body), { decision: "granted" });
  // Server env key wins; the browser-supplied value and cookie never forward.
  assert.equal(captured[0].options.headers.get("x-flylink-ingress-key"), "synthetic-write-ingress-key");
  assert.equal(captured[0].options.headers.get("cookie"), null);

  const noKey = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/me/ads-consent",
    method: "POST",
    body: { decision: "denied" },
    headers: { "content-type": "application/json" },
  }), noKey);
  assert.equal(noKey.statusCode, 400);
  assert.equal(captured.length, 1);

  // Missing write ingress env fails closed 503 before any upstream call.
  const { PORTAL_WRITE_RELAY_INGRESS_KEY, ...envWithoutWriteIngress } = ENV;
  const noEnvHandler = createPortalApiProxyHandler({
    env: envWithoutWriteIngress,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      return upstreamResponse();
    },
  });
  const noEnv = makeResponse();
  await noEnvHandler(makeBffRequest({
    surface: "write",
    path: "v1/me/ads-consent",
    method: "POST",
    body: { decision: "granted" },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "ads-consent-1234567890abcdef",
    },
  }), noEnv);
  assert.equal(noEnv.statusCode, 503);
  assert.deepEqual(JSON.parse(noEnv.body), { error: "portal_relay_not_configured" });
  assert.equal(captured.length, 1);
});

test("BFF desktop-login confirm proxies to portal upstream; redeem stays closed", async () => {
  const captured = [];
  const handler = createPortalApiProxyHandler({
    env: ENV,
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      return upstreamResponse({
        status: 503,
        body: { error: { code: "desktop_login_unavailable" } },
      });
    },
  });
  const res = makeResponse();
  await handler(makeBffRequest({
    surface: "write",
    path: "v1/desktop-login/confirm",
    method: "POST",
    body: {
      state: "A".repeat(43),
      codeChallenge: "b".repeat(43),
      redirectPort: 53123,
      email: "a@example.com",
    },
    headers: {
      "content-type": "application/json",
      "idempotency-key": "desktop-login-1234567890",
      cookie: "__Host-PortalSession=" + "a".repeat(43),
    },
  }), res);
  // The proxy forwards; the backend flag (default off) answers 503.
  assert.equal(res.statusCode, 503);
  assert.equal(captured.length, 1);
  assert.equal(
    captured[0].url,
    "https://portal.gccwebos.com/api/write/v1/desktop-login/confirm",
  );
  assert.equal(
    captured[0].options.headers.get("idempotency-key"),
    "desktop-login-1234567890",
  );
  assert.equal(captured[0].options.headers.get("cookie"), null);
  assert.equal(captured[0].options.headers.get("x-flylink-ingress-key"), null);

  // Redeem/refresh/revoke are desktop-direct: never portal BFF routes.
  for (const path of [
    "v1/desktop-login/redeem",
    "v1/desktop-login/refresh",
    "v1/desktop-login/revoke",
  ]) {
    const blocked = makeResponse();
    await handler(makeBffRequest({
      surface: "write",
      path,
      method: "POST",
      body: {},
      headers: {
        "content-type": "application/json",
        "idempotency-key": "desktop-login-1234567890",
      },
    }), blocked);
    assert.equal(blocked.statusCode, 403, path);
  }
  assert.equal(captured.length, 1);
});
