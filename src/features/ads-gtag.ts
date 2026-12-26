import { readAdsUserDataConsent } from "./ads-attribution";

// Google Ads conversion measurement (gtag.js) in Advanced Consent
// Mode: the tag loads immediately with every consent type denied by
// default, so Google receives only cookieless, redacted pings until
// the user grants ad user-data consent; only then are ad cookies
// stored. This does NOT widen ads-attribution: click-ID capture and
// server-side binding stay strictly consent-gated there.
// Conversion labels are the account's public tag labels (Ads UI > Goals > Conversions), baked in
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
// Last consent state pushed to gtag (null = nothing pushed yet).
// Dedupes updateAdsConsent so focus/resume re-reads in the consent
// panel do not spam consent updates.
let appliedConsent: boolean | null = null;
// Explicit decision handed to updateAdsConsent before the tag loaded
// (e.g. the portal server decision, which may differ from the site
// cookie): init honours it over the cookie so the config ping never
// fires under a stale granted state.
let consentOverride: boolean | null = null;

function consentState(granted: boolean) {
  return {
    ad_storage: granted ? "granted" : "denied",
    ad_user_data: granted ? "granted" : "denied",
    // Personalization and analytics stay off in every state.
    ad_personalization: "denied",
    analytics_storage: "denied",
  };
}

// Official gtag.js stub shape: entries must be `arguments` objects.
// gtag.js ignores plain arrays pushed to dataLayer, so an arrow stub
// spreading rest args into an array silently drops every command
// (consent, config and conversions alike).
function createGtagStub(w: GtagWindow): (...args: unknown[]) => void {
  return function gtagStub() {
    // eslint-disable-next-line prefer-rest-params -- gtag.js requires the arguments object itself
    w.dataLayer!.push(arguments);
  };
}

export function initAdsGtag(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as GtagWindow;
  if (loaded) {
    // Defensive: if the gtag stub was wiped (never in production),
    // recreate it with the current consent state instead of letting
    // track calls throw on a missing gtag.
    if (!w.gtag) {
      w.dataLayer = w.dataLayer ?? [];
      w.gtag = createGtagStub(w);
      w.gtag("consent", "update", consentState(appliedConsent ?? false));
    }
    return true;
  }
  w.dataLayer = w.dataLayer ?? [];
  w.gtag = w.gtag ?? createGtagStub(w);
  // Advanced Consent Mode order: denied default BEFORE js/config so
  // the very first ping is cookieless, then redaction + URL
  // passthrough, then a granted update only if consent already
  // exists, then config and the tag itself.
  w.gtag("consent", "default", consentState(false));
  w.gtag("set", "ads_data_redaction", true);
  w.gtag("set", "url_passthrough", true);
  w.gtag("js", new Date());
  const granted = consentOverride ?? (readAdsUserDataConsent() === "granted");
  if (granted) w.gtag("consent", "update", consentState(true));
  appliedConsent = granted;
  w.gtag("config", ADS_CONVERSION_ID);
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${ADS_CONVERSION_ID}`;
  document.head.appendChild(script);
  loaded = true;
  return true;
}

// Called by the consent panel whenever a decision is confirmed or
// changed (site cookie choice, portal server decision). Loads the
// tag if needed and pushes a consent update only on a real change:
// granted starts ad cookies, denied returns to cookieless pings.
export function updateAdsConsent(granted: boolean): void {
  if (typeof window === "undefined") return;
  consentOverride = granted;
  if (!loaded || !(window as GtagWindow).gtag) {
    const wasLoaded = loaded;
    initAdsGtag();
    if (!wasLoaded) return;
    // Stub was recreated with the previous state; fall through to
    // push the new state if it differs.
  }
  if (appliedConsent === granted) return;
  appliedConsent = granted;
  (window as GtagWindow).gtag!("consent", "update", consentState(granted));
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
  // Advanced mode: a real, confirmed purchase pings even without
  // consent (cookieless while denied); dedup still applies.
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
// pings cookieless while consent is denied and is deduped by
// purchaseRef, in its own dedup
// namespace so it can neither block nor be blocked by a wallet
// Purchase that happens to share an id. The claim code is never sent.
export function trackAdsGiftCardPurchase(input: {
  transactionId: string;
  value: number;
  currency: string;
}): boolean {
  if (typeof window === "undefined" || !input.transactionId) return false;
  if (alreadySent(`gift_card_purchase:${input.transactionId}`)) return false;
  if (!initAdsGtag()) return false;
  (window as GtagWindow).gtag!("event", "gift_card_purchase", {
    transaction_id: input.transactionId,
    value: input.value,
    currency: input.currency,
  });
  return true;
}

// Upper bound on how long registration navigation waits for the
// signup signals to be delivered before proceeding anyway.
export const SIGNUP_TRACKING_TIMEOUT_MS = 1500;

export function trackAdsSignUp(onComplete?: () => void): boolean {
  if (typeof window === "undefined") {
    onComplete?.();
    return false;
  }
  // Only called after a real registration success; pings cookieless
  // while consent is denied (Advanced Consent Mode).
  //
  // The desktop registration flow full-page navigates right after
  // signup (cookie session / gift-card claim return), which used to
  // race the async gtag script and could cut the conversion ping
  // off before it left the page. When the caller passes onComplete
  // (its navigation), both events carry event_callback +
  // transport_type beacon and onComplete runs exactly once: after
  // both callbacks fire, or after SIGNUP_TRACKING_TIMEOUT_MS if
  // gtag never answers, whichever comes first. Navigation is never
  // blocked longer than that.
  let finished = false;
  let pendingCallbacks = 0;
  const finish = () => {
    if (finished) return;
    finished = true;
    onComplete?.();
  };
  const eventDelivered = () => {
    pendingCallbacks -= 1;
    if (pendingCallbacks <= 0) finish();
  };
  const deliveryParams = onComplete
    ? {
        transport_type: "beacon",
        event_callback: eventDelivered,
        event_timeout: SIGNUP_TRACKING_TIMEOUT_MS,
      }
    : {};
  const label = signupConversionLabel();
  if (onComplete) {
    pendingCallbacks = label?.trim() ? 2 : 1;
    window.setTimeout(finish, SIGNUP_TRACKING_TIMEOUT_MS);
  }
  if (!sendConversion(label, deliveryParams)) {
    finish();
    return false;
  }
  (window as GtagWindow).gtag!("event", "sign_up", {
    method: "email",
    ...deliveryParams,
  });
  return true;
}
