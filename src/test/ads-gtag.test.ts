import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { PortalRechargeOrder } from "../features/user-portal/recharge";

const storeKey = "gccwebos.portal-ads-conversions.v1";
const legacyKey = "gccwebos-ads-conversion-sent-v1";
const grant = () => { document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/"; };
const clearConsent = () => { document.cookie = "gccwebos-ad-user-data-consent-v1=; Path=/; Max-Age=0"; };
const dom = (globalThis as unknown as { jsdom: { reconfigure(options: {url: string}): void } }).jsdom;
const tag = window as Window & {dataLayer?: unknown[][]; gtag?: (...args: unknown[]) => void};
const events = () => Array.from(tag.dataLayer ?? [], command => Array.from(command)).filter(e => e[0] === "event");
function resetTag() {
  delete tag.dataLayer;
  delete tag.gtag;
  document.head.innerHTML = "";
}

function credited(patch: Partial<PortalRechargeOrder> = {}): PortalRechargeOrder {
  return {
    orderRef: "payorder_test.2", status: "credited", currency: "CNY", currencyExponent: 2,
    amountMinor: 2599, expectedPaidCoinUnits: 137, offerRef: "offer_1", quoteVersion: 1,
    paymentMethod: "alipay", adapterKey: "xsd_v1", providerOrderRef: "not_sent",
    walletOperationRef: "operation", walletLotRef: "lot", nextAction: null,
    createdAt: "", expiresAt: "", updatedAt: "", ...patch,
  };
}

describe("Ads measurement on the isolated production-origin DOM", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("PROD", true);
    dom.reconfigure({url: "https://web.flinkvpn.com/web/"});
    clearConsent();
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetTag();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    clearConsent();
    resetTag();
  });

  it("does not queue, load or mark before grant, and stops after withdrawal", async () => {
    const mod = await import("../features/ads-gtag");
    const register = mod.createAdsSignUpTracker();
    expect(mod.initAdsGtag()).toBe(false);
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(false);
    expect(mod.trackAdsGiftCardPurchase("gift", "session")).toBe(false);
    expect(register(true)).toBe(false);
    expect(window.localStorage.getItem(storeKey)).toBeNull();
    expect(document.head.querySelector("script")).toBeNull();
    grant();
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(true);
    clearConsent();
    expect(mod.trackAdsPurchase(credited({ orderRef: "other" }), "session")).toBe(false);
    expect(register(true)).toBe(false);
    expect(mod.initAdsGtag()).toBe(false);
  });

  it.each(["http://localhost:4176", "https://web.flinkvpn.com.example.org", "https://preview.vercel.app",
    "https://web.flinkvpn.com/#portal=redeem&code=example", "https://portal.flinkvpn.com/?token=example"])(
    "does not send from preview or sensitive URL %s", async url => {
      dom.reconfigure({url});
      grant();
      const mod = await import("../features/ads-gtag");
      expect(mod.trackAdsPurchase(credited(), "session")).toBe(false);
      expect(document.querySelector("script")).toBeNull();
    });

  it("blocks development even with a trusted test hostname", async () => {
    vi.stubEnv("PROD", false);
    grant();
    const mod = await import("../features/ads-gtag");
    expect(mod.initAdsGtag()).toBe(false);
  });

  it.each(["alipay", "wechat_pay"] as const)("records exactly one monetary event for %s from credited minor units", async paymentMethod => {
    grant();
    const mod = await import("../features/ads-gtag");
    const order = credited({paymentMethod});
    expect(mod.trackAdsPurchase(order, "session")).toBe(true);
    expect(mod.trackAdsPurchase(order, "session")).toBe(false);
    expect(document.querySelectorAll("script")).toHaveLength(1);
    expect(events()).toEqual([
      ["event", "conversion", {
        send_to: mod.ADS_CONVERSION_ID + "/" + mod.ADS_PURCHASE_CONVERSION_LABEL,
        transaction_id: order.orderRef, value: 25.99, currency: "CNY",
      }],
      ["event", "purchase", {transaction_id: order.orderRef}],
    ]);
    expect(JSON.parse(window.localStorage.getItem(storeKey)!)).toEqual([order.orderRef]);
  });

  it.each([
    {status: "created"}, {status: "entry_ready"}, {status: "pending"}, {status: "payment_verified"},
    {status: "reconciliation_required"}, {status: "failed_no_charge"}, {status: "expired"},
    {providerOrderRef: null}, {walletOperationRef: null}, {walletLotRef: null},
    {amountMinor: 0}, {amountMinor: -25}, {amountMinor: 0.9}, {amountMinor: Number.NaN},
    {amountMinor: Number.POSITIVE_INFINITY}, {amountMinor: Number.MAX_SAFE_INTEGER + 1},
    {currency: "USD"}, {currency: "cny"}, {currency: "COINS"}, {currency: ""},
    {currencyExponent: 0}, {currencyExponent: 3}, {paymentMethod: "paypal"}, {adapterKey: "sandbox"},
    {orderRef: ""}, {orderRef: "a@b.invalid"}, {orderRef: "x".repeat(65)},
  ] as Partial<PortalRechargeOrder>[])("fails closed on %j without suppressing a later valid credit", async patch => {
    grant();
    const mod = await import("../features/ads-gtag");
    expect(mod.trackAdsPurchase(credited(patch), "session")).toBe(false);
    expect(events()).toEqual([]);
    expect(mod.trackAdsPurchase(credited({amountMinor: 1}), "session")).toBe(true);
    expect(events()[0][2]).toMatchObject({value: 0.01});
  });

  it("never treats a Coin debit or a generic arbitrary value as a recharge", async () => {
    grant();
    const mod = await import("../features/ads-gtag");
    for (const paidCoins of [0, 10, 20]) {
      const order = { status: "delivered", paidCoins, bonusCoins: 20 - paidCoins, amountUnits: 20, orderRef: "plan" };
      expect(mod.trackAdsPurchase(order as never, "session")).toBe(false);
    }
    expect(mod.trackAdsPurchase({transactionId: "arbitrary", value: 20, currency: "CNY"} as never, "session")).toBe(false);
    expect(events()).toEqual([]);
  });

  it("deduplicates a same-origin mobile receipt, legacy Web session and module reload", async () => {
    window.localStorage.setItem(storeKey, JSON.stringify(["mobile"]));
    window.sessionStorage.setItem(legacyKey, JSON.stringify(["legacy"]));
    grant();
    const mod = await import("../features/ads-gtag");
    for (const orderRef of ["mobile", "legacy"]) {
      expect(mod.trackAdsPurchase(credited({orderRef}), "session")).toBe(false);
    }
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(true);
    vi.resetModules();
    resetTag();
    window.sessionStorage.clear();
    const next = await import("../features/ads-gtag");
    expect(next.trackAdsPurchase(credited(), "session")).toBe(false);
    expect(events()).toEqual([]);
  });

  it("retains only the last 100 sent order ids", async () => {
    grant();
    const mod = await import("../features/ads-gtag");
    for (let i = 0; i <= 100; i++) {
      expect(mod.trackAdsPurchase(credited({orderRef: "order_" + i}), "session")).toBe(true);
    }
    const ids = JSON.parse(window.localStorage.getItem(storeKey)!);
    expect(ids).toHaveLength(100);
    expect(ids[0]).toBe("order_1");
  });

  it("keeps memory dedup when both stores are blocked", async () => {
    grant();
    const mod = await import("../features/ads-gtag");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw Error("denied"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("denied"); });
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(true);
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(false);
  });

  it("does not poison dedup when tag submission fails", async () => {
    grant();
    const mod = await import("../features/ads-gtag");
    expect(mod.initAdsGtag()).toBe(true);
    const actual = tag.gtag;
    tag.gtag = () => { throw Error("disabled"); };
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(false);
    tag.gtag = actual;
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(true);
  });

  it("requires the matching server grant for account-bound measurements when enabled", async () => {
    vi.stubEnv("VITE_PUBLIC_ADS_CLICK_BINDING_ENABLED", "true");
    grant();
    const mod = await import("../features/ads-gtag");
    const {setPortalAdsServerConsent} = await import("../features/ads-attribution");
    for (const decision of ["unknown", "denied"] as const) {
      setPortalAdsServerConsent("session", decision);
      expect(mod.trackAdsPurchase(credited(), "session")).toBe(false);
    }
    setPortalAdsServerConsent("other", "granted");
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(false);
    setPortalAdsServerConsent("session", "granted");
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(true);
  });

  it("gift-card consumption stays an observation with no revenue or collision with a recharge", async () => {
    grant();
    const mod = await import("../features/ads-gtag");
    const id = credited().orderRef;
    expect(mod.trackAdsGiftCardPurchase(id, "session")).toBe(true);
    expect(mod.trackAdsGiftCardPurchase(id, "session")).toBe(false);
    expect(events()).toEqual([["event", "gift_card_purchase", {transaction_id: id}]]);
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(true);
  });

  it("measures only the active returned order and ignores history even across remounts", async () => {
    grant();
    const { usePortalRecharge } = await import("../features/user-portal/recharge/use-portal-recharge");
    const current = credited();
    const other = credited({orderRef: "unrelated_history"});
    const client = {
      listOffers: vi.fn(async () => []), listOrders: vi.fn(async () => [other, current]),
      createOrder: vi.fn(), getOrder: vi.fn(), captureOrder: vi.fn(),
    };
    const onWalletMutation = vi.fn();
    const mount = () => renderHook(() => usePortalRecharge({
      client, enabled: true, sessionRef: "synthetic", sessionGeneration: 1,
      onWalletMutation, onSessionInvalid: vi.fn(), paymentRedirect: vi.fn(),
    }));
    const history = mount();
    await waitFor(() => expect(history.result.current.available).toBe(true));
    expect(events()).toEqual([]);
    history.unmount();
    for (let n = 1; n <= 2; n++) {
      window.sessionStorage.setItem("gccwebos-portal-recharge-return-v1", JSON.stringify({
        version: 1, orderRef: current.orderRef, captureIdempotencyKey: "portal_capture_return_1",
      }));
      const active = mount();
      await waitFor(() => expect(onWalletMutation).toHaveBeenCalledTimes(n));
      active.unmount();
    }
    expect(events().filter(event => event[1] === "conversion").map(event => event[2])).toEqual([
      expect.objectContaining({ transaction_id: current.orderRef, value: 25.99, currency: "CNY" }),
    ]);
    expect(client.captureOrder).not.toHaveBeenCalled();
  });

  it("uses a random event id per confirmed registration and the configured action labels", async () => {
    grant();
    vi.stubEnv("VITE_PUBLIC_ADS_SIGNUP_CONVERSION_LABEL", "signup-label");
    vi.stubEnv("VITE_PUBLIC_ADS_PURCHASE_CONVERSION_LABEL", "purchase-label");
    const mod = await import("../features/ads-gtag");
    const register = mod.createAdsSignUpTracker();
    expect(register(false)).toBe(false);
    expect(register(true)).toBe(true);
    expect(register(true)).toBe(false);
    const id = expect.stringMatching(/^signup_[a-f0-9-]{36}$/);
    expect(events()).toEqual([
      ["event", "conversion", {send_to: mod.ADS_CONVERSION_ID + "/signup-label", transaction_id: id}],
      ["event", "sign_up", {method: "email", transaction_id: id}],
    ]);
    expect(mod.createAdsSignUpTracker()(true)).toBe(true);
    expect(events()[2][2]).not.toEqual(events()[0][2]);
    expect(mod.trackAdsPurchase(credited(), "session")).toBe(true);
    expect(events()[4][2]).toMatchObject({send_to: mod.ADS_CONVERSION_ID + "/purchase-label"});
  });
});
