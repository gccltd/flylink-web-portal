// Load-state audit, Phase 2 track A.
//
// Commerce client (src/features/user-portal/commerce/commerce-client.ts):
// this is the load path for the marketplace/offers view AND the coin-order
// half of the orders view. Its internal `request()` does a plain
// `await fetchFn(url, init)` — NO timeout, NO AbortController, NO signal
// at all. That is the concrete unit-level evidence for Phase-1 LOAD-P1-02
// (business fetches unbounded). The "no timeout" tests below pin the
// current behaviour honestly: a hung request stays pending past 60 s.
// If a timeout is ever added, these tests must be updated deliberately.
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

  test("NO TIMEOUT (P1-02): a hung listOffers stays pending past 60 s and is sent with no signal", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn<typeof fetch>(async () => new Promise<Response>(() => {}));
    const client = createPortalCoinCommerceClient({ fetchFn });
    const pending = client.listOffers({ sessionRef: SESSION });
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal).toBeUndefined();
  });

  test("NO TIMEOUT (P1-02): a hung listOrders stays pending past 60 s", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn<typeof fetch>(async () => new Promise<Response>(() => {}));
    const client = createPortalCoinCommerceClient({ fetchFn });
    const pending = client.listOrders({ sessionRef: SESSION, limit: 25 });
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).toBe(false);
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
