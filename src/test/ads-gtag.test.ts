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

  it("advanced mode: loads immediately with denied default and fires cookieless pings without consent", async () => {
    const mod = await import("../features/ads-gtag");
    expect(mod.initAdsGtag()).toBe(true);
    // Idempotent: a second init does not reload or re-emit defaults.
    expect(mod.initAdsGtag()).toBe(true);
    expect(document.head.querySelectorAll("script")).toHaveLength(1);
    expect(document.head.querySelector("script")?.src).toContain("AW-18479876998");
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    // Consent default (all denied) comes before js/config so the
    // first ping is already cookieless; redaction + url passthrough
    // are set before config.
    const idx = (pred: (e: unknown[]) => boolean) => layer.findIndex(pred);
    const defaultIdx = idx((e) => e[0] === "consent" && e[1] === "default");
    expect(layer[defaultIdx][2]).toEqual({
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
    expect(defaultIdx).toBeLessThan(idx((e) => e[0] === "js"));
    expect(idx((e) => e[0] === "set" && e[1] === "ads_data_redaction" && e[2] === true))
      .toBeLessThan(idx((e) => e[0] === "config"));
    expect(idx((e) => e[0] === "set" && e[1] === "url_passthrough" && e[2] === true))
      .toBeLessThan(idx((e) => e[0] === "config"));
    // No consent update to granted without a granted decision.
    expect(layer.some((e) => e[0] === "consent" && e[1] === "update"
      && (e[2] as { ad_storage?: string }).ad_storage === "granted")).toBe(false);
    // Real conversions still ping (cookieless) and dedupe holds.
    expect(mod.trackAdsPurchase({ transactionId: "o1", value: 20, currency: "CNY" })).toBe(true);
    expect(mod.trackAdsPurchase({ transactionId: "o1", value: 20, currency: "CNY" })).toBe(false);
    expect(mod.trackAdsSignUp()).toBe(true);
    expect(layer.filter((e) => e[0] === "event" && e[1] === "conversion")).toHaveLength(2);
  });

  it("denied cookie still loads denied and pings; updateAdsConsent flips both ways once per change", async () => {
    document.cookie = "gccwebos-ad-user-data-consent-v1=v1.denied; Path=/";
    const mod = await import("../features/ads-gtag");
    expect(mod.initAdsGtag()).toBe(true);
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    const updates = () => layer.filter((e) => e[0] === "consent" && e[1] === "update");
    expect(updates()).toHaveLength(0);
    mod.updateAdsConsent(true);
    mod.updateAdsConsent(true);
    expect(updates()).toHaveLength(1);
    expect(updates()[0][2]).toEqual({
      ad_storage: "granted",
      ad_user_data: "granted",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
    mod.updateAdsConsent(false);
    expect(updates()).toHaveLength(2);
    expect((updates()[1][2] as { ad_storage: string }).ad_storage).toBe("denied");
    expect((updates()[1][2] as { ad_user_data: string }).ad_user_data).toBe("denied");
  });

  it("granted cookie updates to granted after the denied default, before config", async () => {
    document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
    const mod = await import("../features/ads-gtag");
    expect(mod.initAdsGtag()).toBe(true);
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    const idx = (pred: (e: unknown[]) => boolean) => layer.findIndex(pred);
    const defaultIdx = idx((e) => e[0] === "consent" && e[1] === "default");
    const updateIdx = idx((e) => e[0] === "consent" && e[1] === "update");
    expect((layer[defaultIdx][2] as { ad_storage: string }).ad_storage).toBe("denied");
    expect((layer[updateIdx][2] as { ad_storage: string }).ad_storage).toBe("granted");
    expect(defaultIdx).toBeLessThan(updateIdx);
    expect(updateIdx).toBeLessThan(idx((e) => e[0] === "config"));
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

  it("gift-card observation event pings cookieless without granted consent, deduped", async () => {
    const mod = await import("../features/ads-gtag");
    expect(mod.trackAdsGiftCardPurchase({ transactionId: "gcp_2", value: 30, currency: "CNY" })).toBe(true);
    expect(mod.trackAdsGiftCardPurchase({ transactionId: "gcp_2", value: 30, currency: "CNY" })).toBe(false);
    expect(document.head.querySelector("script")?.src).toContain("AW-18479876998");
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    expect(layer.filter((e) => e[0] === "event" && e[1] === "gift_card_purchase")).toHaveLength(1);
    expect(layer.filter((e) => e[0] === "event" && e[1] === "conversion")).toHaveLength(0);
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

  it("track calls never throw if the gtag stub was wiped after load", async () => {
    const mod = await import("../features/ads-gtag");
    expect(mod.initAdsGtag()).toBe(true);
    delete (window as unknown as Record<string, unknown>).dataLayer;
    delete (window as unknown as Record<string, unknown>).gtag;
    expect(mod.trackAdsPurchase({ transactionId: "o9", value: 20, currency: "CNY" })).toBe(true);
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    expect(layer.some((e) => e[0] === "event" && e[1] === "purchase")).toBe(true);
  });

  it("fires sign_up with consent", async () => {
    document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
    const mod = await import("../features/ads-gtag");
    expect(mod.trackAdsSignUp()).toBe(true);
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    expect(layer.some((e) => e[0] === "event" && e[1] === "sign_up")).toBe(true);
  });
});
