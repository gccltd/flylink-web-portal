// Load-state audit, Phase 3 (LOAD-P1-02).
//
// Recharge client (src/features/user-portal/recharge/portal-recharge-client.ts):
// its internal `request()` had no timeout, so the GET reads (offers /
// orders / order status) hung forever like the commerce reads. They now
// share the 15 s read bound. The POST writes stay unbounded on purpose:
// createOrder already carries a caller signal with a 30 s deadline at the
// hook level (use-portal-recharge.ts), and aborting a money mutation
// mid-flight needs a per-endpoint retry-safety audit first.
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  createPortalRechargeClient
} from "../../src/features/user-portal/recharge/portal-recharge-client";

const SESSION = "session_alpha";

function neverFetch() {
  return vi.fn<typeof fetch>(async () => new Promise<Response>(() => {}));
}

/** A fetch that hangs until its AbortSignal fires, like a real hung request. */
function hangingFetch() {
  const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("The operation was aborted.", "AbortError"));
      });
    });
  });
  return fetchFn;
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

describe("recharge client reads: 15 s bound (P1-02)", () => {
  test("listOffers rejects at the 15 s bound when the network hangs", async () => {
    vi.useFakeTimers();
    const fetchFn = hangingFetch();
    const client = createPortalRechargeClient({ fetchFn });
    const promise = client.listOffers({ sessionRef: SESSION });
    const isSettled = track(promise);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(isSettled()).toBe(true);
    await expect(promise).rejects.toMatchObject({
      code: "payment_recharge_request_failed",
      retryable: true
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/coins/recharge/offers");
    expect(init.method).toBe("GET");
    expect(init.signal?.aborted).toBe(true);
  });

  test("listOrders rejects at the 15 s bound when the network hangs", async () => {
    vi.useFakeTimers();
    const fetchFn = hangingFetch();
    const client = createPortalRechargeClient({ fetchFn });
    const promise = client.listOrders({ sessionRef: SESSION });
    const isSettled = track(promise);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(isSettled()).toBe(true);
    await expect(promise).rejects.toMatchObject({ code: "payment_recharge_request_failed" });
  });

  test("getOrder rejects at the 15 s bound when the network hangs", async () => {
    vi.useFakeTimers();
    const fetchFn = hangingFetch();
    const client = createPortalRechargeClient({ fetchFn });
    const promise = client.getOrder({ sessionRef: SESSION, orderRef: "order_001" });
    const isSettled = track(promise);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(isSettled()).toBe(true);
    await expect(promise).rejects.toMatchObject({ code: "payment_recharge_request_failed" });
  });
});

describe("recharge client writes: caller signal preserved, POST unbounded (P1-02 boundary)", () => {
  test("createOrder forwards an already-aborted caller signal (fails fast)", async () => {
    // The mock honours the signal like a real fetch: an aborted signal
    // rejects at once, so the create fails fast instead of hanging.
    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      if (init?.signal?.aborted) {
        throw new DOMException("The operation was aborted.", "AbortError");
      }
      return new Response("{}", { status: 201 });
    });
    const client = createPortalRechargeClient({ fetchFn });
    const controller = new AbortController();
    controller.abort();
    await expect(client.createOrder({
      sessionRef: SESSION,
      offerRef: "offer_001",
      idempotencyKey: "idem_001_1234567890",
      signal: controller.signal
    })).rejects.toMatchObject({ code: "payment_recharge_request_failed" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal?.aborted).toBe(true);
  });

  test("createOrder POST stays pending past 60 s when the network hangs", async () => {
    // Deliberate scope boundary: the hook-level 30 s deadline aborts the
    // caller signal in the real flow; the client itself does not bound
    // POSTs, and a bound here needs the retry-safety audit first.
    vi.useFakeTimers();
    const fetchFn = neverFetch();
    const client = createPortalRechargeClient({ fetchFn });
    const isSettled = track(client.createOrder({
      sessionRef: SESSION,
      offerRef: "offer_001",
      idempotencyKey: "idem_001_1234567890"
    }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(isSettled()).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/coins/recharge/orders");
    expect(init.method).toBe("POST");
  });
});
