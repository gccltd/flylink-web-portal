import type { PortalRechargeOrder } from "./user-portal/recharge";
import { hasPortalAdsServerGrant, isAdsClickBindingEnabled, readAdsUserDataConsent } from "./ads-attribution";

// Google Ads conversion measurement (gtag.js). Consent-gated: the tag is
// only loaded after the user granted ad user-data consent, matching the
// existing ads-attribution consent model. Conversion labels are the
// account's public tag labels (Ads UI > Goals > Conversions), baked in
// as defaults so every surface (portal + web) emits send_to even when
// a project's build env omits them — the portal build previously
// shipped without the signup label, so registrations there never
// carried send_to. Build-time env still overrides when set.
export const ADS_CONVERSION_ID = "AW-18479876998";
export const ADS_PURCHASE_CONVERSION_LABEL = "vR9_CODj6IgdEIaX8utE";
export const ADS_SIGNUP_CONVERSION_LABEL = "1h7KCKjvp8wdEIaX8utE";

type GtagWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
};

// Static member access (not dynamic env[name]) so Vite's define
// replacement in vite.portal.config.ts inlines the labels; envPrefix
// is [] so nothing else reaches the bundle.
function purchaseConversionLabel(): string | undefined {
  const env = (import.meta as ImportMeta & {
    readonly env?: Record<string, string | undefined>;
  }).env;
  return import.meta.env.VITE_PUBLIC_ADS_PURCHASE_CONVERSION_LABEL
    || env?.VITE_PUBLIC_ADS_PURCHASE_CONVERSION_LABEL
    || ADS_PURCHASE_CONVERSION_LABEL;
}

function signupConversionLabel(): string | undefined {
  const env = (import.meta as ImportMeta & {
    readonly env?: Record<string, string | undefined>;
  }).env;
  return import.meta.env.VITE_PUBLIC_ADS_SIGNUP_CONVERSION_LABEL
    || env?.VITE_PUBLIC_ADS_SIGNUP_CONVERSION_LABEL
    || ADS_SIGNUP_CONVERSION_LABEL;
}

let loaded = false;
const origins = new Set([
  "https://portal.flinkvpn.com", "https://web.flinkvpn.com",
  "https://portal.gccwebos.com", "https://web.gccwebos.com",
]);

function allowed() {
  if (typeof window === "undefined" || !import.meta.env.PROD || !origins.has(window.location.origin)) return false;
  const { search, hash } = window.location;
  const sensitive = /(?:^|[?&#/])(?:code|email|password|token|access_token|id_token|refresh_token|subscription|claim|adsClick)=/i;
  return ![search, hash].some(part => sensitive.test(decodeURIComponent(part)))
    && readAdsUserDataConsent() === "granted";
}

export function initAdsGtag(): boolean {
  try {
    if (!allowed()) return false;
    if (loaded) return true;
    const w = window as GtagWindow;
    w.dataLayer ??= [];
    // The Google tag command queue uses an Arguments object for each command.
    // eslint-disable-next-line prefer-rest-params
    w.gtag ??= function () { w.dataLayer!.push(arguments); };
    w.gtag("consent", "default", {
      ad_storage: "granted",
      ad_user_data: "granted",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
    w.gtag("js", new Date());
    w.gtag("config", ADS_CONVERSION_ID, {
      allow_ad_personalization_signals: false,
      page_location: window.location.origin + "/",
      page_referrer: "",
    });
    const script = document.createElement("script");
    script.async = true;
    script.referrerPolicy = "origin";
    script.src = `https://www.googletagmanager.com/gtag/js?id=${ADS_CONVERSION_ID}`;
    document.head.appendChild(script);
    loaded = true;
    return true;
  } catch { return false; }
}

// Same payment reference and same-origin receipt format as the mobile Portal.
const SENT_KEY = "gccwebos.portal-ads-conversions.v1";
const LEGACY_KEY = "gccwebos-ads-conversion-sent-v1";
const local = new Set<string>();
const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u.test(id);

function receipts(legacy = false): string[] {
  try {
    const raw = legacy ? window.sessionStorage.getItem(LEGACY_KEY) : window.localStorage.getItem(SENT_KEY);
    const ids: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(ids) ? ids.filter(id => typeof id === "string") : [];
  } catch { return []; }
}

function once(id: string, send: (tag: NonNullable<GtagWindow["gtag"]>) => void) {
  if (!initAdsGtag() || local.has(id) || receipts().includes(id) || receipts(true).includes(id)) return false;
  local.add(id);
  try {
    send((window as GtagWindow).gtag!);
  } catch {
    local.delete(id);
    return false;
  }
  try { window.localStorage.setItem(SENT_KEY, JSON.stringify([...receipts(), id].slice(-100))); }
  catch { /* Keep in-memory protection if storage is blocked. */ }
  return true;
}

function accountAllowed(sessionRef: string) {
  return Boolean(sessionRef) && (!isAdsClickBindingEnabled() || hasPortalAdsServerGrant(sessionRef));
}

export function trackAdsPurchase(order: PortalRechargeOrder, sessionRef: string): boolean {
  if (!accountAllowed(sessionRef) || order?.status !== "credited" || order.adapterKey !== "xsd_v1" ||
      !["alipay", "wechat_pay"].includes(order.paymentMethod) || !validId(order.orderRef) ||
      ![order.providerOrderRef, order.walletOperationRef, order.walletLotRef].every(ref => typeof ref === "string" && ref.trim()) ||
      order.currency !== "CNY" || order.currencyExponent !== 2 ||
      !Number.isSafeInteger(order.amountMinor) || order.amountMinor <= 0) return false;
  const label = purchaseConversionLabel()?.trim();
  if (!label) return false;
  const transaction_id = order.orderRef;
  return once(transaction_id, tag => {
    tag("event", "conversion", {
      send_to: `${ADS_CONVERSION_ID}/${label}`, transaction_id,
      value: order.amountMinor / 10 ** order.currencyExponent, currency: order.currency,
    });
    // Keep the observation non-monetary. Its failure must not repeat the conversion.
    try { tag("event", "purchase", { transaction_id }); } catch { /* already queued */ }
  });
}

export function trackAdsGiftCardPurchase(purchaseRef: string, sessionRef: string): boolean {
  if (!accountAllowed(sessionRef) || !validId(purchaseRef)) return false;
  return once(`gift_card_purchase:${purchaseRef}`, tag => {
    tag("event", "gift_card_purchase", { transaction_id: purchaseRef });
  });
}

export function createAdsSignUpTracker() {
  let id: string | undefined;
  return (created: boolean): boolean => {
    const label = signupConversionLabel()?.trim();
    if (!created || !label) return false;
    try { id ??= "signup_" + crypto.randomUUID(); } catch { return false; }
    const transaction_id = id;
    return once(id, tag => {
      tag("event", "conversion", { send_to: `${ADS_CONVERSION_ID}/${label}`, transaction_id });
      try { tag("event", "sign_up", { method: "email", transaction_id }); } catch { /* already queued */ }
    });
  };
}
