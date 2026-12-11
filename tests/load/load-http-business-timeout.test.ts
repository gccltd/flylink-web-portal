// Load-state audit, Phase 2 track A.
//
// Generic portal HTTP layer (src/features/user-portal/user-portal-http.ts):
// `jsonRequest` bounds ONLY 8 auth paths with a 15 s GET / 30 s non-GET
// Promise.race timeout (session, password session/second-factor,
// registration, browser-session, browser-session/logout,
// access-requests/reset-link). Every business read below goes through the
// SAME jsonRequest with `controller = null` — no timeout, no AbortSignal
// of its own. These tests pin that for the three business reads that feed
// the dashboard hydration chain and the orders view:
//
//   fetchSecurityState   GET /api/portal/security/current
//   fetchCurrentResource GET /api/portal/resources/current
//   fetchPaymentOrders   GET /api/portal/payments/current
//   fetchCurrentState    GET /api/portal/access-requests/current, then
//                        GET /api/portal/security/current (serial)
//
// LOAD-P1-02 (fixed 2026-12-11): every GET business read through
// jsonRequest is now bounded to 15 s — the same bound the auth reads and
// the wallet/referral clients already have. The "still pending after 60 s"
// pins below for fetchCurrentResource / fetchPaymentOrders were updated
// deliberately for that fix. Business POST writes through jsonRequest stay
// UNBOUNDED on purpose: aborting a mutation mid-flight needs a
// per-endpoint retry-safety audit first (pinned at the bottom of this file).
//
// The "still pending after 60 s" tests use fake timers + a never-resolving
// fetch; if a timeout is ever added, they must be updated deliberately.
import { afterEach, describe, expect, test, vi } from "vitest";

import { createHttpUserPortalClient } from "../../src/features/user-portal/user-portal-client";

const SESSION = "session_alpha";
const USER = "user_001";

const SECURITY = {
  security: {
    authenticatorBound: true,
    initialAccount: false,
    passkeyEnabled: true,
    passkeyExported: false,
    setupRequired: false
  }
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function neverFetch() {
  return vi.fn<typeof fetch>(async () => new Promise<Response>(() => {}));
}

/** Tracks settlement of a promise without awaiting it. */
function track(promise: Promise<unknown>) {
  let settled = false;
  void promise.then(() => { settled = true; }, () => { settled = true; });
  return () => settled;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("portal HTTP business reads: success / mapping", () => {
  test("fetchSecurityState maps all five flags", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse(SECURITY))
    });
    await expect(client.fetchSecurityState({ sessionRef: SESSION })).resolves.toEqual({
      authenticatorBound: true,
      initialAccount: false,
      passkeyEnabled: true,
      passkeyExported: false,
      setupRequired: false
    });
  });

  test("fetchSecurityState treats missing flags as false instead of throwing", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse({ security: {} }))
    });
    await expect(client.fetchSecurityState({ sessionRef: SESSION })).resolves.toEqual({
      authenticatorBound: false,
      initialAccount: false,
      passkeyEnabled: false,
      passkeyExported: false,
      setupRequired: false
    });
  });

  test("fetchSecurityState treats a missing security object as all-false", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse({}))
    });
    await expect(client.fetchSecurityState({ sessionRef: SESSION })).resolves.toEqual({
      authenticatorBound: false,
      initialAccount: false,
      passkeyEnabled: false,
      passkeyExported: false,
      setupRequired: false
    });
  });

  test("fetchSecurityState degrades to marked fallback on a 500 instead of rejecting (P1-04)", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse({ error: "portal request failed" }, 500))
    });
    await expect(client.fetchSecurityState({ sessionRef: SESSION })).resolves.toEqual({
      authenticatorBound: false,
      initialAccount: false,
      passkeyEnabled: false,
      passkeyExported: false,
      setupRequired: false,
      securityDegraded: true
    });
  });

  test("fetchSecurityState degrades to marked fallback on a 503 (P1-04)", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse({ error: "portal request failed" }, 503))
    });
    await expect(client.fetchSecurityState({ sessionRef: SESSION })).resolves.toEqual({
      authenticatorBound: false,
      initialAccount: false,
      passkeyEnabled: false,
      passkeyExported: false,
      setupRequired: false,
      securityDegraded: true
    });
  });

  test("fetchSecurityState success carries no degraded marker (no false positive)", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse(SECURITY))
    });
    const state = await client.fetchSecurityState({ sessionRef: SESSION });
    expect(state.securityDegraded).toBeUndefined();
  });

  test("fetchSecurityState still rejects on a missing sessionRef (input validation, not a read failure)", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse(SECURITY))
    });
    await expect(client.fetchSecurityState({ sessionRef: "  " })).rejects.toThrow();
  });

  test("fetchCurrentResource maps the available state", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse({
        resource: {
          state: "available",
          plan: { id: "monthly_basic", durationDays: 30, monthlyTrafficGb: 50 },
          validUntil: "2026-09-14T00:00:00.000Z",
          setupAvailable: false
        }
      }))
    });
    await expect(client.fetchCurrentResource({ sessionRef: SESSION })).resolves.toEqual({
      state: "available",
      plan: { id: "monthly_basic", durationDays: 30, monthlyTrafficGb: 50 },
      validUntil: "2026-09-14T00:00:00.000Z",
      setupAvailable: false
    });
  });

  test("fetchPaymentOrders maps an empty payments list to []", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse({ payments: { orders: [] } }))
    });
    await expect(client.fetchPaymentOrders({ userRef: USER, sessionRef: SESSION }))
      .resolves.toEqual([]);
  });

  test("fetchPaymentOrders maps one legacy payment order", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse({
        payments: {
          orders: [{
            orderRef: "pay_001",
            plan: "monthly_basic",
            amountMinor: 2_000,
            channel: "alipay",
            currency: "CNY",
            status: "paid_access_delivered",
            createdAt: "2026-07-27T13:00:00.000Z"
          }]
        }
      }))
    });
    const orders = await client.fetchPaymentOrders({ userRef: USER, sessionRef: SESSION });
    expect(orders).toHaveLength(1);
    expect(orders[0].orderRef).toBe("pay_001");
    expect(orders[0].status).toBe("paid_access_delivered");
  });
});

describe("portal HTTP business reads: 15 s bound (P1-02)", () => {
  test("fetchSecurityState degrades at the 15 s bound when the network hangs (P1-04)", async () => {
    vi.useFakeTimers();
    const fetchFn = neverFetch();
    const client = createHttpUserPortalClient({ fetchFn });
    const promise = client.fetchSecurityState({ sessionRef: SESSION });
    const isSettled = track(promise);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(isSettled()).toBe(true);
    await expect(promise).resolves.toEqual({
      authenticatorBound: false,
      initialAccount: false,
      passkeyEnabled: false,
      passkeyExported: false,
      setupRequired: false,
      securityDegraded: true
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/security/current");
  });

  test("fetchCurrentResource rejects at the 15 s bound when the network hangs (P1-02)", async () => {
    vi.useFakeTimers();
    const fetchFn = neverFetch();
    const client = createHttpUserPortalClient({ fetchFn });
    const promise = client.fetchCurrentResource({ sessionRef: SESSION });
    const isSettled = track(promise);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(isSettled()).toBe(true);
    await expect(promise).rejects.toThrow("Portal request timed out.");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/resources/current");
  });

  test("fetchPaymentOrders rejects at the 15 s bound when the network hangs (P1-02)", async () => {
    vi.useFakeTimers();
    const fetchFn = neverFetch();
    const client = createHttpUserPortalClient({ fetchFn });
    const promise = client.fetchPaymentOrders({ userRef: USER, sessionRef: SESSION });
    const isSettled = track(promise);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(isSettled()).toBe(true);
    await expect(promise).rejects.toThrow("Portal request timed out.");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/payments/current");
  });

  test("fetchCurrentState rejects at the 15 s bound when access-requests/current hangs (P1-02)", async () => {
    // The first serial read of hydration is a GET, so it is bounded too —
    // a hung access-requests call now fails fast (and the page's hydration
    // catch shows the retryable unavailable state) instead of stalling
    // hydration forever.
    vi.useFakeTimers();
    const fetchFn = neverFetch();
    const client = createHttpUserPortalClient({ fetchFn });
    const promise = client.fetchCurrentState({ userRef: USER, sessionRef: SESSION });
    const isSettled = track(promise);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(isSettled()).toBe(true);
    await expect(promise).rejects.toThrow("Portal request timed out.");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toContain("/api/portal/access-requests/current");
  });

  test("fetchCurrentState hydration resolves with degraded security when the serial security call hangs (P1-04)", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/api/portal/access-requests/current")) {
        return jsonResponse({ items: [], accountEntitlements: [] });
      }
      return new Promise<Response>(() => {});
    });
    const client = createHttpUserPortalClient({ fetchFn });
    const promise = client.fetchCurrentState({ userRef: USER, sessionRef: SESSION });
    const isSettled = track(promise);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(isSettled()).toBe(true);
    const state = await promise;
    // The access-requests call completed; the serial security call hit the
    // 15 s bound and degraded instead of stalling hydration past 60 s.
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(String(fetchFn.mock.calls[1]?.[0])).toBe("/api/portal/security/current");
    expect(state.security).toEqual({
      authenticatorBound: false,
      initialAccount: false,
      passkeyEnabled: false,
      passkeyExported: false,
      setupRequired: false,
      securityDegraded: true
    });
    expect(state.subscriptionRequests).toEqual([]);
  });

  test("fetchCurrentState resolves with degraded security when the security call returns 503 (P1-04)", async () => {
    // Was: a 503 on the serial security read rejected the whole state
    // load. Now hydration succeeds with fallback flags marked degraded.
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/api/portal/access-requests/current")) {
        return jsonResponse({ items: [], accountEntitlements: [] });
      }
      return jsonResponse({ error: "portal request failed" }, 503);
    });
    const client = createHttpUserPortalClient({ fetchFn });
    const state = await client.fetchCurrentState({ userRef: USER, sessionRef: SESSION });
    expect(state.security).toEqual({
      authenticatorBound: false,
      initialAccount: false,
      passkeyEnabled: false,
      passkeyExported: false,
      setupRequired: false,
      securityDegraded: true
    });
    expect(state.subscriptionRequests).toEqual([]);
  });

  test("fetchCurrentState keeps real security flags when the security call succeeds (no false degrade)", async () => {
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/api/portal/access-requests/current")) {
        return jsonResponse({ items: [], accountEntitlements: [] });
      }
      return jsonResponse(SECURITY);
    });
    const client = createHttpUserPortalClient({ fetchFn });
    const state = await client.fetchCurrentState({ userRef: USER, sessionRef: SESSION });
    expect(state.security).toEqual({
      authenticatorBound: true,
      initialAccount: false,
      passkeyEnabled: true,
      passkeyExported: false,
      setupRequired: false
    });
  });
});

describe("portal HTTP business writes: deliberately UNBOUNDED (P1-02 boundary)", () => {
  test("createPaymentCheckout stays pending past 60 s when the network hangs", async () => {
    // Deliberate scope boundary, not an oversight: bounding a POST means
    // aborting a mutation mid-flight, and each business write needs its
    // own retry-safety audit (idempotency / server dedupe) before it gets
    // a timeout. If a bound is ever added here, update this test with it.
    vi.useFakeTimers();
    const fetchFn = neverFetch();
    const client = createHttpUserPortalClient({ fetchFn });
    const isSettled = track(client.createPaymentCheckout({
      userRef: USER,
      sessionRef: SESSION,
      planId: "monthly_basic",
      clientTarget: "clash",
      channel: "alipay",
      device: "web"
    }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(isSettled()).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/payments/checkout");
    expect(init.method).toBe("POST");
    expect(init.signal).toBeUndefined();
  });
});
