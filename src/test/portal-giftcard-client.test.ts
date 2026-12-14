import { expect, test, vi } from "vitest";
import {
  createPortalGiftcardClient,
  PortalGiftcardClientError,
} from "../features/user-portal/giftcard/giftcard-client";
import { readPortalLocation, redeemReturnHash, writePortalLocation } from "../features/user-portal/portal-browser-session";

const CODE = "A".repeat(32);
const SESSION = "cognito_read_only";

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function clientWith(response: Response) {
  const fetchFn = vi.fn(async () => response);
  return { fetchFn, client: createPortalGiftcardClient({ fetchFn: fetchFn as never }) };
}

test("credited coins redemption parses amount and lot usage", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(200, {
    redemption: {
      redemptionRef: "gcr_test1",
      status: "credited",
      kind: "coins",
      title: "新春礼包",
      creditedAt: "2026-12-12T00:00:00.000Z",
      replayed: false,
      amountUnits: 500,
      usage: {
        lotRef: "lot_1", issuedUnits: 500, availableUnits: 500,
        heldUnits: 0, consumedUnits: 0, expiredUnits: 0,
        expiresAt: "2026-12-19T00:00:00.000Z",
      },
    },
  }));
  const result = await client.redeem({ sessionRef: SESSION, code: CODE });
  expect(result).toMatchObject({
    status: "credited", kind: "coins", amountUnits: 500,
    coinsUsage: { issuedUnits: 500, availableUnits: 500, expiresAt: "2026-12-19T00:00:00.000Z" },
    subscriptionUsage: null,
  });
  const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("/api/portal/giftcard/redeem");
  expect(JSON.parse(String(init.body))).toEqual({ code: CODE, channel: "web" });
});

test("credited subscription redemption parses the queued window", async () => {
  const { client } = clientWith(jsonResponse(200, {
    redemption: {
      redemptionRef: "gcr_test2",
      status: "credited",
      kind: "subscription",
      title: "月卡",
      creditedAt: "2026-12-12T00:00:00.000Z",
      replayed: true,
      usage: {
        entitlementRef: "ent_1", plan: "monthly", status: "queued",
        validFrom: "2027-01-01T00:00:00.000Z",
        validUntil: "2027-01-31T00:00:00.000Z",
        trafficLimitBytes: 214748364800, usedBytes: 0,
        usageUnavailable: false, usageLastObservedAt: null,
      },
    },
  }));
  const result = await client.redeem({ sessionRef: SESSION, code: CODE });
  expect(result).toMatchObject({
    status: "credited", kind: "subscription", replayed: true, amountUnits: null,
    subscriptionUsage: {
      validFrom: "2027-01-01T00:00:00.000Z",
      validUntil: "2027-01-31T00:00:00.000Z",
    },
  });
});

test("202 still-processing redemption is not presented as credited", async () => {
  const { client } = clientWith(jsonResponse(202, {
    redemption: {
      redemptionRef: "gcr_test3", status: "pending", kind: "coins",
      title: null, creditedAt: null, replayed: false,
    },
  }));
  const result = await client.redeem({ sessionRef: SESSION, code: CODE });
  expect(result.status).toBe("pending");
  expect(result.amountUnits).toBeNull();
});

test("generic 400 maps to invalid_code without leaking card state", async () => {
  const { client } = clientWith(jsonResponse(400, {
    error: { code: "giftcard_code_invalid", message: "code is invalid or expired" },
  }));
  await expect(client.redeem({ sessionRef: SESSION, code: CODE }))
    .rejects.toMatchObject({ code: "invalid_code", retryable: false });
});

test("429 maps to rate_limited with retry-after", async () => {
  const { client } = clientWith(jsonResponse(429, {
    error: { code: "rate_limited", message: "rate limit exceeded" },
  }, { "retry-after": "60" }));
  await expect(client.redeem({ sessionRef: SESSION, code: CODE }))
    .rejects.toMatchObject({ code: "rate_limited", retryable: true, retryAfterSeconds: 60 });
});

test("503 write gate off and legacy 403 both map to not_enabled", async () => {
  const gated = clientWith(jsonResponse(503, {
    error: { code: "business_write_not_enabled", message: "giftcard writes are not enabled in this environment" },
  }));
  await expect(gated.client.redeem({ sessionRef: SESSION, code: CODE }))
    .rejects.toMatchObject({ code: "not_enabled", retryable: false });
  const legacy = clientWith(jsonResponse(403, { error: "portal_write_not_enabled" }));
  await expect(legacy.client.redeem({ sessionRef: SESSION, code: CODE }))
    .rejects.toMatchObject({ code: "not_enabled", retryable: false });
  // BFF write proxy has no gift card relay route yet (main-repo follow-up).
  const unrelayed = clientWith(jsonResponse(404, { error: "not_found" }));
  await expect(unrelayed.client.redeem({ sessionRef: SESSION, code: CODE }))
    .rejects.toMatchObject({ code: "not_enabled", retryable: false });
});

test("malformed code never reaches the network", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(200, {}));
  await expect(client.redeem({ sessionRef: SESSION, code: "short" }))
    .rejects.toBeInstanceOf(PortalGiftcardClientError);
  expect(fetchFn).not.toHaveBeenCalled();
});

test("status/body mismatch fails closed instead of faking success", async () => {
  const { client } = clientWith(jsonResponse(200, {
    redemption: {
      redemptionRef: "gcr_test4", status: "pending", kind: "coins",
      title: null, creditedAt: null, replayed: false,
    },
  }));
  await expect(client.redeem({ sessionRef: SESSION, code: CODE }))
    .rejects.toMatchObject({ code: "request_failed" });
});

test("redeem hash captures a whitelisted code and write strips it from the URL", () => {
  window.location.hash = `#portal=redeem&code=${CODE}`;
  expect(readPortalLocation()).toEqual({ view: "redeem", orderFilter: "all", redeemCode: CODE });
  writePortalLocation({ view: "redeem", orderFilter: "all", redeemCode: CODE });
  expect(window.location.hash).toBe("#portal=redeem");
  expect(readPortalLocation()).toEqual({ view: "redeem", orderFilter: "all" });
});

test("redeem return hash survives the register/login round-trip only for gift card links", () => {
  window.location.hash = `#portal=redeem&code=${CODE}`;
  expect(redeemReturnHash()).toBe(`#portal=redeem&code=${CODE}`);
  window.location.hash = "#portal=redeem";
  expect(redeemReturnHash()).toBe("#portal=redeem");
  window.location.hash = "#portal=wallet";
  expect(redeemReturnHash()).toBe("");
});

test("code parameter is rejected outside the redeem view and malformed codes are dropped", () => {
  window.location.hash = `#portal=wallet&code=${CODE}`;
  expect(readPortalLocation()).toEqual({ view: "start", orderFilter: "all" });
  window.location.hash = "#portal=redeem&code=not-a-code";
  expect(readPortalLocation()).toEqual({ view: "redeem", orderFilter: "all" });
  window.location.hash = "#portal=redeem&evil=1";
  expect(readPortalLocation()).toEqual({ view: "start", orderFilter: "all" });
});

test("unauthenticated preview parses the face and sends no session header", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(200, {
    preview: {
      kind: "subscription", audience: "all", title: "月卡",
      claimEndAt: "2027-01-01T00:00:00.000Z",
      plan: "offerv_plan_30d_50gb_monthly_v1",
      monthlyTrafficGb: 50, durationDays: 30,
    },
  }));
  const result = await client.previewFace!(CODE);
  expect(result).toMatchObject({
    kind: "subscription", title: "月卡", monthlyTrafficGb: 50,
    durationDays: 30, amountUnits: null,
  });
  const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("/api/write/v1/giftcard/preview");
  expect(JSON.parse(String(init.body))).toEqual({ code: CODE });
  expect(new Headers(init.headers).get("authorization")).toBeNull();
  expect(new Headers(init.headers).get("x-portal-session")).toBeNull();
  expect(init.credentials).toBe("omit");
});

test("preview generic failure, rate limit and gate-off map without leaking", async () => {
  const invalid = clientWith(jsonResponse(400, {
    error: { code: "giftcard_code_invalid", message: "code is invalid or expired" },
  })).client;
  await expect(invalid.previewFace!(CODE)).rejects.toMatchObject({ code: "invalid_code" });
  const limited = clientWith(jsonResponse(429, {
    error: { code: "giftcard_rate_limited" },
  }, { "retry-after": "30" })).client;
  await expect(limited.previewFace!(CODE))
    .rejects.toMatchObject({ code: "rate_limited", retryAfterSeconds: 30 });
  const gated = clientWith(jsonResponse(503, {
    error: { code: "business_write_not_enabled" },
  })).client;
  await expect(gated.previewFace!(CODE)).rejects.toMatchObject({ code: "not_enabled" });
});

test("giftEmail posts code/email/message and resolves only on sent:true", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(200, { sent: true }));
  const result = await client.giftEmail!({
    sessionRef: SESSION, code: CODE,
    email: " friend@example.com ", message: " 生日快乐 ",
  });
  expect(result).toEqual({ sent: true });
  const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("/api/portal/giftcard/gift-email");
  expect(JSON.parse(String(init.body))).toEqual({
    code: CODE, email: "friend@example.com", message: "生日快乐",
  });
});

test("giftEmail maps unconfigured/send-failed/invalid honestly, never as sent", async () => {
  const unconfigured = clientWith(jsonResponse(503, {
    error: { code: "email_not_configured", message: "not configured" },
  })).client;
  await expect(unconfigured.giftEmail!({
    sessionRef: SESSION, code: CODE, email: "friend@example.com",
  })).rejects.toMatchObject({ code: "email_not_configured" });

  const sendFailed = clientWith(jsonResponse(502, {
    error: { code: "email_send_failed" },
  })).client;
  await expect(sendFailed.giftEmail!({
    sessionRef: SESSION, code: CODE, email: "friend@example.com",
  })).rejects.toMatchObject({ code: "email_send_failed" });

  const invalidEmail = clientWith(jsonResponse(400, {
    error: { code: "invalid_email" },
  })).client;
  await expect(invalidEmail.giftEmail!({
    sessionRef: SESSION, code: CODE, email: "friend@example.com",
  })).rejects.toMatchObject({ code: "invalid_email" });

  const claimed = clientWith(jsonResponse(400, {
    error: { code: "giftcard_code_invalid" },
  })).client;
  await expect(claimed.giftEmail!({
    sessionRef: SESSION, code: CODE, email: "friend@example.com",
  })).rejects.toMatchObject({ code: "invalid_code" });

  // A 200 without sent:true is not presented as success.
  const hollow = clientWith(jsonResponse(200, {})).client;
  await expect(hollow.giftEmail!({
    sessionRef: SESSION, code: CODE, email: "friend@example.com",
  })).rejects.toMatchObject({ code: "request_failed" });
});

test("giftEmail rejects malformed email locally without network", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(200, { sent: true }));
  await expect(client.giftEmail!({
    sessionRef: SESSION, code: CODE, email: "not-an-email",
  })).rejects.toBeInstanceOf(PortalGiftcardClientError);
  await expect(client.giftEmail!({
    sessionRef: SESSION, code: CODE, email: "not-an-email",
  })).rejects.toMatchObject({ code: "invalid_email" });
  expect(fetchFn).not.toHaveBeenCalled();
});

test("purchase posts offerRef/themeId with the caller idempotency key and parses the claim code", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(201, {
    purchase: {
      purchaseRef: "gcp_test1", offerRef: "offer_30_100", priceCoins: 30,
      code: CODE, claimEndAt: "2027-03-14T00:00:00.000Z",
      themeId: "black-gold", status: "pending", replayed: false,
    },
  }));
  const result = await client.purchase!({
    sessionRef: SESSION, offerRef: "offer_30_100", themeId: "black-gold",
    idempotencyKey: "giftcard-purchase-test-key-0001",
  });
  expect(result).toMatchObject({
    purchaseRef: "gcp_test1", priceCoins: 30, code: CODE,
    themeId: "black-gold", status: "pending", replayed: false,
  });
  const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("/api/portal/giftcard/purchase");
  expect(JSON.parse(String(init.body))).toEqual({
    offerRef: "offer_30_100", themeId: "black-gold",
  });
  expect(new Headers(init.headers).get("idempotency-key"))
    .toBe("giftcard-purchase-test-key-0001");
});

test("purchase maps insufficient paid coins and offer unavailable honestly", async () => {
  const poor = clientWith(jsonResponse(402, {
    error: { code: "insufficient_paid_coins" },
  })).client;
  await expect(poor.purchase!({
    sessionRef: SESSION, offerRef: "offer_30_100", themeId: "tech-future",
  })).rejects.toMatchObject({ code: "insufficient_paid_coins" });

  const gone = clientWith(jsonResponse(400, {
    error: { code: "offer_unavailable" },
  })).client;
  await expect(gone.purchase!({
    sessionRef: SESSION, offerRef: "offer_30_100", themeId: "tech-future",
  })).rejects.toMatchObject({ code: "offer_unavailable" });

  // A hollow 200 without a purchase/code is never presented as bought.
  const hollow = clientWith(jsonResponse(200, { purchase: { purchaseRef: "gcp_x" } })).client;
  await expect(hollow.purchase!({
    sessionRef: SESSION, offerRef: "offer_30_100", themeId: "tech-future",
  })).rejects.toMatchObject({ code: "request_failed" });
});

test("myGifts GETs the list and stats; reissue posts to the purchase ref", async () => {
  const list = clientWith(jsonResponse(200, {
    items: [{
      purchaseRef: "gcp_test1", offerRef: "offer_30_100", title: "100GB 月度礼品卡",
      priceCoins: 30, themeId: "tech-future", status: "pending",
      claimEndAt: "2027-03-14T00:00:00.000Z",
      createdAt: "2026-12-14T00:00:00.000Z", claimedAt: null,
    }],
    stats: { sent: 1, pending: 1, claimed: 0 },
  }));
  const mine = await list.client.myGifts!({ sessionRef: SESSION });
  expect(mine.stats).toEqual({ sent: 1, pending: 1, claimed: 0 });
  expect(mine.items[0]).toMatchObject({ purchaseRef: "gcp_test1", claimedAt: null });
  const [listUrl, listInit] = list.fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(listUrl).toBe("/api/portal/giftcard/my-gifts");
  expect(listInit.method).toBe("GET");

  const reissue = clientWith(jsonResponse(200, {
    purchase: {
      purchaseRef: "gcp_test1", code: "B".repeat(32),
      claimEndAt: "2027-03-14T00:00:00.000Z", status: "pending",
    },
  }));
  const result = await reissue.client.reissue!({
    sessionRef: SESSION, purchaseRef: "gcp_test1",
    idempotencyKey: "giftcard-reissue-test-key-0001",
  });
  expect(result.code).toBe("B".repeat(32));
  const [url, init] = reissue.fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("/api/portal/giftcard/my-gifts/gcp_test1/reissue");
  expect(new Headers(init.headers).get("idempotency-key"))
    .toBe("giftcard-reissue-test-key-0001");
});
