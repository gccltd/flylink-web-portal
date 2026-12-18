import { beforeEach, describe, expect, it, vi } from "vitest";

describe("ads gtag conversion tracking", () => {
  beforeEach(() => {
    vi.resetModules();
    document.cookie = "gccwebos-ad-user-data-consent-v1=; Path=/; Max-Age=0";
    window.sessionStorage.clear();
    delete (window as unknown as Record<string, unknown>).dataLayer;
    delete (window as unknown as Record<string, unknown>).gtag;
    document.head.innerHTML = "";
  });

  it("does not load or fire without granted consent", async () => {
    const mod = await import("../features/ads-gtag");
    expect(mod.initAdsGtag()).toBe(false);
    expect(mod.trackAdsPurchase({ transactionId: "o1", value: 20, currency: "CNY" })).toBe(false);
    expect(document.head.querySelector("script")).toBeNull();
  });

  it("loads gtag and fires purchase once per transaction with consent", async () => {
    document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
    const mod = await import("../features/ads-gtag");
    expect(mod.trackAdsPurchase({ transactionId: "o2", value: 20, currency: "CNY" })).toBe(true);
    expect(mod.trackAdsPurchase({ transactionId: "o2", value: 20, currency: "CNY" })).toBe(false);
    const script = document.head.querySelector("script");
    expect(script?.src).toContain("AW-18479876998");
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    expect(layer.some((e) => e[0] === "config" && e[1] === "AW-18479876998")).toBe(true);
    expect(layer.filter((e) => e[0] === "event" && e[1] === "purchase")).toHaveLength(1);
  });

  it("carries conversion labels in send_to when configured", async () => {
    document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
    vi.stubEnv("VITE_PUBLIC_ADS_PURCHASE_CONVERSION_LABEL", "purchase-label");
    vi.stubEnv("VITE_PUBLIC_ADS_SIGNUP_CONVERSION_LABEL", "signup-label");
    const mod = await import("../features/ads-gtag");
    expect(mod.trackAdsPurchase({ transactionId: "o3", value: 20, currency: "CNY" })).toBe(true);
    expect(mod.trackAdsSignUp()).toBe(true);
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    const conversions = layer.filter((e) => e[0] === "event" && e[1] === "conversion");
    expect(conversions).toHaveLength(2);
    expect((conversions[0][2] as { send_to: string }).send_to)
      .toBe("AW-18479876998/purchase-label");
    expect((conversions[1][2] as { send_to: string }).send_to)
      .toBe("AW-18479876998/signup-label");
    vi.unstubAllEnvs();
  });

  it("uses baked-in account labels when build env omits them", async () => {
    document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
    const mod = await import("../features/ads-gtag");
    expect(mod.trackAdsPurchase({ transactionId: "recharge_1", value: 30, currency: "CNY" })).toBe(true);
    expect(mod.trackAdsPurchase({ transactionId: "recharge_1", value: 30, currency: "CNY" })).toBe(false);
    expect(mod.trackAdsSignUp()).toBe(true);
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    const conversions = layer.filter((e) => e[0] === "event" && e[1] === "conversion");
    expect(conversions).toHaveLength(2);
    expect(conversions[0][2]).toMatchObject({
      send_to: "AW-18479876998/vR9_CODj6IgdEIaX8utE",
      transaction_id: "recharge_1", value: 30, currency: "CNY",
    });
    expect((conversions[1][2] as { send_to: string }).send_to)
      .toBe("AW-18479876998/1h7KCKjvp8wdEIaX8utE");
  });

  it("gift-card purchase fires only the observation event, never the Purchase conversion", async () => {
    document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
    const mod = await import("../features/ads-gtag");
    expect(mod.trackAdsGiftCardPurchase({ transactionId: "gcp_1", value: 30, currency: "CNY" })).toBe(true);
    // Deduped by purchaseRef: a replayed confirm cannot double-fire.
    expect(mod.trackAdsGiftCardPurchase({ transactionId: "gcp_1", value: 30, currency: "CNY" })).toBe(false);
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    const observed = layer.filter((e) => e[0] === "event" && e[1] === "gift_card_purchase");
    expect(observed).toHaveLength(1);
    expect(observed[0][2]).toMatchObject({
      transaction_id: "gcp_1", value: 30, currency: "CNY",
    });
    expect(observed[0][2]).not.toHaveProperty("send_to");
    // No conversion event and no Purchase label anywhere: the Coins
    // were already counted at wallet recharge.
    expect(layer.filter((e) => e[0] === "event" && e[1] === "conversion")).toHaveLength(0);
    expect(layer.filter((e) => e[0] === "event" && e[1] === "purchase")).toHaveLength(0);
    expect(JSON.stringify(layer)).not.toContain("vR9_CODj6IgdEIaX8utE");
  });

  it("gift-card observation event does not load or fire without granted consent", async () => {
    const mod = await import("../features/ads-gtag");
    expect(mod.trackAdsGiftCardPurchase({ transactionId: "gcp_2", value: 30, currency: "CNY" })).toBe(false);
    expect(document.head.querySelector("script")).toBeNull();
  });

  it("gift-card observation never blocks the wallet Purchase conversion", async () => {
    document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
    const mod = await import("../features/ads-gtag");
    // Same id on both paths: separate dedup namespaces, so the
    // wallet recharge still fires its Purchase conversion.
    expect(mod.trackAdsGiftCardPurchase({ transactionId: "shared_1", value: 30, currency: "CNY" })).toBe(true);
    expect(mod.trackAdsPurchase({ transactionId: "shared_1", value: 30, currency: "CNY" })).toBe(true);
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    const conversions = layer.filter((e) => e[0] === "event" && e[1] === "conversion");
    expect(conversions).toHaveLength(1);
    expect(conversions[0][2]).toMatchObject({
      send_to: "AW-18479876998/vR9_CODj6IgdEIaX8utE",
      transaction_id: "shared_1", value: 30, currency: "CNY",
    });
  });

  it("fires sign_up with consent", async () => {
    document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
    const mod = await import("../features/ads-gtag");
    expect(mod.trackAdsSignUp()).toBe(true);
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    expect(layer.some((e) => e[0] === "event" && e[1] === "sign_up")).toBe(true);
  });
});
