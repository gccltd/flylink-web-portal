// Load-state audit, Phase 2 track A.
//
// Commerce client (src/features/user-portal/commerce/commerce-client.ts):
// this is the load path for the marketplace/offers view AND the coin-order
// half of the orders view.
//
// LOAD-P1-02 (fixed 2026-12-11): its internal `request()` now bounds every
// GET read to 15 s with an AbortController (same bound the wallet/referral
// clients already have); `readPlanSwitchState`, which bypasses `request()`,
// got the same inline bound. The "no timeout" tests below that pinned a
// hung request staying pending past 60 s were updated deliberately for
// that fix. Business POST writes stay UNBOUNDED on purpose — aborting a
// mutation mid-flight needs a per-endpoint retry-safety audit first
// (pinned at the bottom of this file).
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  createPortalCoinCommerceClient,
  PortalCoinCommerceClientError
} from "../../src/features/user-portal/commerce/commerce-client";

const SESSION = "session_alpha";

const PLAN_OFFER = {
  offerRef: "offer_monthly_50gb",
  offerVersionRef: "offerversion_monthly_50gb_1",
  category: "plan",
  title: { zh: "月付 50 GB", en: "Monthly 50 GB" },
  summary: { zh: "每月 50 GB", en: "50 GB each month" },
  importantNotices: { zh: ["购买后自动交付"], en: ["Delivered automatically after purchase"] },
  baseCoinUnits: 20,
  referencePrice: { currency: "CNY", amountMinor: 2_000 },
  acceptedCoinTypes: ["bonus_coins", "paid_coins", "reward_coins"],
  delivery: {
    kind: "subscription_plan",
    durationDays: 30,
    monthlyTrafficGb: 50,
    trafficGb: null,
    neverExpires: false,
    discountBasisPoints: 500
  }
};

const DATA_PACK_OFFER = {
  offerRef: "offer_data_100gb",
  offerVersionRef: "offerversion_data_100gb_1",
  category: "data_pack",
  title: { zh: "100 GB 流量包", en: "100 GB data pack" },
  summary: { zh: "永久有效", en: "Never expires" },
  importantNotices: { zh: ["仅限平台自营服务"], en: ["For platform-operated services only"] },
  baseCoinUnits: 30,
  referencePrice: { currency: "CNY", amountMinor: 3_000 },
  acceptedCoinTypes: ["paid_coins", "reward_coins"],
  delivery: {
    kind: "data_pack",
    durationDays: null,
    monthlyTrafficGb: null,
    trafficGb: 100,
    neverExpires: true,
    discountBasisPoints: null
  }
};

const COIN_ORDER = {
  orderRef: "order_consumption_001",
  offer: PLAN_OFFER,
  amountUnits: 20,
  allocation: [{ coinType: "paid_coins", amountUnits: 20 }],
  paymentStatus: "captured",
  cancelUntil: "2026-07-27T12:30:00.000Z",
  fulfillment: { status: "delivered", safeCode: null },
  createdAt: "2026-07-27T12:00:00.000Z",
  updatedAt: "2026-07-27T12:01:00.000Z"
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("commerce client load states (marketplace + coin orders)", () => {
  test("success: listOffers resolves the full offer list", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse({ offers: [PLAN_OFFER, DATA_PACK_OFFER] }))
    });
    await expect(client.listOffers({ sessionRef: SESSION })).resolves.toEqual([
      PLAN_OFFER,
      DATA_PACK_OFFER
    ]);
  });

  test("success: listOrders resolves one page with a null cursor", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse({ orders: [COIN_ORDER], nextCursor: null }))
    });
    const page = await client.listOrders({ sessionRef: SESSION, limit: 25 });
    expect(page.orders).toHaveLength(1);
    expect(page.orders[0].orderRef).toBe("order_consumption_001");
    expect(page.nextCursor).toBeNull();
  });

  test("empty: listOffers with zero offers resolves to an empty list", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse({ offers: [] }))
    });
    await expect(client.listOffers({ sessionRef: SESSION })).resolves.toEqual([]);
  });

  test("empty: listOrders with zero orders resolves to an empty page", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse({ orders: [], nextCursor: null }))
    });
    await expect(client.listOrders({ sessionRef: SESSION, limit: 25 })).resolves.toEqual({
      orders: [],
      nextCursor: null
    });
  });

  test("malformed: offer with an unknown category is rejected", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse({
        offers: [{ ...PLAN_OFFER, category: "mystery_bundle" }]
      }))
    });
    await expect(client.listOffers({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "commerce_request_failed", retryable: true });
  });

  test("malformed: offer with an extra field is rejected (exact-shape projection)", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse({
        offers: [{ ...PLAN_OFFER, surpriseField: 1 }]
      }))
    });
    await expect(client.listOffers({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "commerce_request_failed" });
  });

  test("malformed: duplicate orderRef inside one page is rejected", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse({
        orders: [COIN_ORDER, { ...COIN_ORDER, createdAt: "2026-07-27T11:00:00.000Z" }],
        nextCursor: null
      }))
    });
    await expect(client.listOrders({ sessionRef: SESSION, limit: 25 }))
      .rejects.toMatchObject({ code: "commerce_request_failed" });
  });

  test("malformed: orders page not in newest-first order is rejected", async () => {
    const older = { ...COIN_ORDER, orderRef: "order_consumption_000", createdAt: "2026-07-27T11:00:00.000Z" };
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse({ orders: [older, COIN_ORDER], nextCursor: null }))
    });
    await expect(client.listOrders({ sessionRef: SESSION, limit: 25 }))
      .rejects.toMatchObject({ code: "commerce_request_failed" });
  });

  test("malformed: non-JSON body is rejected as a failed request", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => new Response("not json {{", { status: 200 }))
    });
    await expect(client.listOffers({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "commerce_request_failed" });
  });

  test("error: structured 503 maps to commerce_unavailable, retryable", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse(
        { error: { code: "commerce_unavailable", retryable: true } },
        503
      ))
    });
    await expect(client.listOffers({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "commerce_unavailable", retryable: true });
  });

  test("error: structured 429 maps to commerce_rate_limited, retryable", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse(
        { error: { code: "commerce_rate_limited", retryable: true } },
        429
      ))
    });
    await expect(client.listOrders({ sessionRef: SESSION, limit: 25 }))
      .rejects.toMatchObject({ code: "commerce_rate_limited", retryable: true });
  });

  test("error: structured 400 maps to commerce_request_invalid, NOT retryable", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => jsonResponse(
        { error: { code: "commerce_request_invalid", retryable: false } },
        400
      ))
    });
    await expect(client.listOffers({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "commerce_request_invalid", retryable: false });
  });

  test("error: transport failure maps to retryable request failure", async () => {
    const client = createPortalCoinCommerceClient({
      fetchFn: vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    });
    await expect(client.listOffers({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "commerce_request_failed", retryable: true });
  });

  test("TIMEOUT (P1-02): a hung listOffers rejects at the 15 s bound with a retryable failure", async () => {
    vi.useFakeTimers();
    const fetchFn = hangingFetch();
    const client = createPortalCoinCommerceClient({ fetchFn });
    const pending = client.listOffers({ sessionRef: SESSION });
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(14_999);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    await expect(pending).rejects.toMatchObject({
      code: "commerce_request_failed",
      retryable: true
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/catalog/offers");
    // The read is now sent with a real AbortSignal (it was undefined before).
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal?.aborted).toBe(true);
  });

  test("TIMEOUT (P1-02): a hung listOrders rejects at the 15 s bound", async () => {
    vi.useFakeTimers();
    const fetchFn = hangingFetch();
    const client = createPortalCoinCommerceClient({ fetchFn });
    const pending = client.listOrders({ sessionRef: SESSION, limit: 25 });
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(15_000);
    expect(settled).toBe(true);
    await expect(pending).rejects.toMatchObject({
      code: "commerce_request_failed",
      retryable: true
    });
  });

  test("TIMEOUT (P1-02): a hung getOffer rejects at the 15 s bound", async () => {
    vi.useFakeTimers();
    const fetchFn = hangingFetch();
    const client = createPortalCoinCommerceClient({ fetchFn });
    const pending = client.getOffer({ sessionRef: SESSION, offerRef: "offer_monthly_50gb" });
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(15_000);
    expect(settled).toBe(true);
    await expect(pending).rejects.toMatchObject({ code: "commerce_request_failed" });
  });

  test("TIMEOUT (P1-02): a hung readPlanSwitchState rejects at the 15 s bound", async () => {
    vi.useFakeTimers();
    const fetchFn = hangingFetch();
    const client = createPortalCoinCommerceClient({ fetchFn });
    const pending = client.readPlanSwitchState({ sessionRef: SESSION });
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(15_000);
    expect(settled).toBe(true);
    await expect(pending).rejects.toMatchObject({ code: "commerce_request_failed" });
  });

  test("TIMEOUT (P1-02): a hung createOrder POST stays pending past 60 s (writes deliberately unbounded)", async () => {
    // Deliberate scope boundary, not an oversight: bounding a POST means
    // aborting a mutation mid-flight. createOrder carries an idempotency
    // key, but the per-endpoint retry-safety audit is a separate decision.
    vi.useFakeTimers();
    const fetchFn = vi.fn<typeof fetch>(async () => new Promise<Response>(() => {}));
    const client = createPortalCoinCommerceClient({ fetchFn });
    const pending = client.createOrder({
      sessionRef: SESSION,
      quoteRef: "quote_001",
      idempotencyKey: "idem_001_1234567890"
    });
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/portal/commerce/orders");
    expect(init.method).toBe("POST");
  });

  test("duplicate requests: the client has NO in-flight merge — two concurrent listOffers fetch twice", async () => {
    // Honest behaviour pin: no de-duplication exists at this layer.
    const fetchFn = vi.fn(async () => jsonResponse({ offers: [PLAN_OFFER] }));
    const client = createPortalCoinCommerceClient({ fetchFn });
    await Promise.all([
      client.listOffers({ sessionRef: SESSION }),
      client.listOffers({ sessionRef: SESSION })
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
