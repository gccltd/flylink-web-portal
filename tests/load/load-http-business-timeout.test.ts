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
//                        GET /api/portal/security/current (serial — the
//                        second call blocks hydration; Phase-1 LOAD-P1-04)
//
// The "still pending after 60 s" tests are the unit-level evidence for
// Phase-1 LOAD-P1-02. They use fake timers + a never-resolving fetch; if
// a timeout is ever added, they must be updated deliberately.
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

  test("fetchSecurityState rejects on a 500 with the server error text", async () => {
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => jsonResponse({ error: "portal request failed" }, 500))
    });
    await expect(client.fetchSecurityState({ sessionRef: SESSION })).rejects.toThrow();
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

describe("portal HTTP business reads: NO TIMEOUT (P1-02)", () => {
  test("fetchSecurityState stays pending past 60 s when the network hangs", async () => {
    vi.useFakeTimers();
    const fetchFn = neverFetch();
    const client = createHttpUserPortalClient({ fetchFn });
    const isSettled = track(client.fetchSecurityState({ sessionRef: SESSION }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(isSettled()).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/security/current");
  });

  test("fetchCurrentResource stays pending past 60 s when the network hangs", async () => {
    vi.useFakeTimers();
    const fetchFn = neverFetch();
    const client = createHttpUserPortalClient({ fetchFn });
    const isSettled = track(client.fetchCurrentResource({ sessionRef: SESSION }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(isSettled()).toBe(false);
    const [url] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/resources/current");
  });

  test("fetchPaymentOrders stays pending past 60 s when the network hangs", async () => {
    vi.useFakeTimers();
    const fetchFn = neverFetch();
    const client = createHttpUserPortalClient({ fetchFn });
    const isSettled = track(client.fetchPaymentOrders({ userRef: USER, sessionRef: SESSION }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(isSettled()).toBe(false);
    const [url] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/payments/current");
  });

  test("fetchCurrentState hydration stalls past 60 s when the serial security call hangs (P1-04 path)", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/api/portal/access-requests/current")) {
        return jsonResponse({ items: [], accountEntitlements: [] });
      }
      return new Promise<Response>(() => {});
    });
    const client = createHttpUserPortalClient({ fetchFn });
    const isSettled = track(client.fetchCurrentState({ userRef: USER, sessionRef: SESSION }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(isSettled()).toBe(false);
    // The access-requests call completed; the serial security call is the
    // one still hanging — hydration has no fallback past it.
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(String(fetchFn.mock.calls[1]?.[0])).toBe("/api/portal/security/current");
  });

  test("fetchCurrentState rejects outright when the security call returns 503 (no degraded hydration)", async () => {
    // Honest behaviour pin for P1-04: in the legacy path the security read
    // is awaited serially inside fetchCurrentState, so a 503 there fails
    // the whole state load instead of degrading to the fallback flags.
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/api/portal/access-requests/current")) {
        return jsonResponse({ items: [], accountEntitlements: [] });
      }
      return jsonResponse({ error: "portal request failed" }, 503);
    });
    const client = createHttpUserPortalClient({ fetchFn });
    await expect(client.fetchCurrentState({ userRef: USER, sessionRef: SESSION }))
      .rejects.toThrow();
  });
});
