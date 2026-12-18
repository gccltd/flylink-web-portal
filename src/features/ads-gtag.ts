import { readAdsUserDataConsent } from "./ads-attribution";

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

export function initAdsGtag(): boolean {
  if (typeof window === "undefined" || loaded) return loaded;
  if (readAdsUserDataConsent() !== "granted") return false;
  const w = window as GtagWindow;
  w.dataLayer = w.dataLayer ?? [];
  w.gtag = w.gtag ?? ((...args: unknown[]) => { w.dataLayer!.push(args); });
  w.gtag("js", new Date());
  w.gtag("consent", "default", {
    ad_storage: "granted",
    ad_user_data: "granted",
    ad_personalization: "denied",
    analytics_storage: "denied",
  });
  w.gtag("config", ADS_CONVERSION_ID);
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${ADS_CONVERSION_ID}`;
  document.head.appendChild(script);
  loaded = true;
  return true;
}

function sendConversion(labelValue: string | undefined, params: Record<string, unknown>) {
  if (!initAdsGtag()) return false;
  const w = window as GtagWindow;
  const label = labelValue?.trim();
  if (label) {
    w.gtag!("event", "conversion", {
      send_to: `${ADS_CONVERSION_ID}/${label}`,
      ...params,
    });
  }
  return true;
}

const SENT_KEY = "gccwebos-ads-conversion-sent-v1";

function alreadySent(transactionId: string): boolean {
  try {
    const raw = window.sessionStorage.getItem(SENT_KEY);
    const sent: string[] = raw ? JSON.parse(raw) : [];
    if (sent.includes(transactionId)) return true;
    sent.push(transactionId);
    window.sessionStorage.setItem(SENT_KEY, JSON.stringify(sent.slice(-50)));
    return false;
  } catch {
    return false;
  }
}

export function trackAdsPurchase(input: {
  transactionId: string;
  value: number;
  currency: string;
}): boolean {
  if (typeof window === "undefined" || !input.transactionId) return false;
  if (readAdsUserDataConsent() !== "granted") return false;
  if (alreadySent(input.transactionId)) return false;
  const params = {
    transaction_id: input.transactionId,
    value: input.value,
    currency: input.currency,
  };
  if (!sendConversion(purchaseConversionLabel(), params)) return false;
  (window as GtagWindow).gtag!("event", "purchase", params);
  return true;
}

// Gift-card purchases spend already-purchased Coins whose value was
// counted once, at wallet recharge, by trackAdsPurchase. Firing the
// Purchase conversion again here double-counts the same Coins, so a
// confirmed gift purchase only emits this standalone observation
// event: no "conversion" event and no Purchase send_to label. It
// stays consent-gated and deduped by purchaseRef, in its own dedup
// namespace so it can neither block nor be blocked by a wallet
// Purchase that happens to share an id. The claim code is never sent.
export function trackAdsGiftCardPurchase(input: {
  transactionId: string;
  value: number;
  currency: string;
}): boolean {
  if (typeof window === "undefined" || !input.transactionId) return false;
  if (readAdsUserDataConsent() !== "granted") return false;
  if (alreadySent(`gift_card_purchase:${input.transactionId}`)) return false;
  if (!initAdsGtag()) return false;
  (window as GtagWindow).gtag!("event", "gift_card_purchase", {
    transaction_id: input.transactionId,
    value: input.value,
    currency: input.currency,
  });
  return true;
}

export function trackAdsSignUp(): boolean {
  if (typeof window === "undefined") return false;
  if (readAdsUserDataConsent() !== "granted") return false;
  if (!sendConversion(signupConversionLabel(), {})) return false;
  (window as GtagWindow).gtag!("event", "sign_up", { method: "email" });
  return true;
}
