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

  it("fires sign_up with consent", async () => {
    document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
    const mod = await import("../features/ads-gtag");
    expect(mod.trackAdsSignUp()).toBe(true);
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    expect(layer.some((e) => e[0] === "event" && e[1] === "sign_up")).toBe(true);
  });
});
