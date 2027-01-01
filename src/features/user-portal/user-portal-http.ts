import type {
  HttpUserPortalClientOptions,
  PortalAuthMode,
  PortalCurrentResource,
  PortalCurrentResourceSetupDelivery,
  PortalHumanVerificationInput,
  PortalAdsConsentClient,
  PortalAdsConsentState,
  PortalSecondFactorKind,
  PortalSession,
  PortalUserSecurityState,
  UserPortalClient
} from "./user-portal-types";
import { createPortalBrowserFetch, readCookieSession, withPortalAuthLock } from "./portal-browser-session";
import {
  clearPortalCognitoSession,
  completePortalCognitoTotpChallenge,
  isPortalCognitoLoginEnabled,
  PortalCognitoChallengeError,
  portalCognitoAssociateTotp,
  portalCognitoChangePassword,
  portalCognitoConfirmForgotPassword,
  portalCognitoConfirmSignUp,
  portalCognitoForgotPassword,
  portalCognitoLogin,
  portalCognitoMfaEnabled,
  portalCognitoResendCode,
  portalCognitoSignUp,
  portalCognitoVerifyTotp,
  PORTAL_ASSISTANT_PATH,
  PORTAL_GIFTCARD_MY_GIFTS_PATH,
  portalAssistantFetch,
  portalBffPath,
  portalGiftcardMyGiftsFetch,
  portalReadFetch,
  portalWriteFetch,
  readStoredPortalCognitoEmail,
  refreshPortalSession,
} from "./portal-cognito-auth";
import { createPortalReferralClient, type PortalReferralClient } from "./referrals/referral-client";
import { createPortalGiftcardClient, type PortalGiftcardClient } from "./giftcard/giftcard-client";
import { createPortalSupportClient, type PortalSupportClient } from "./support/support-client";
import type { PortalNotificationsClient } from "./notifications/notifications-client";
import {
  backendFactor,
  backendHumanVerification,
  createQrDataUri,
  historySummaryForRequests,
  legalAgreementProof,
  mapAccessRequest,
  mapAccountEntitlement,
  mapBackendHumanChallenge,
  mapPaymentOrder,
  mapRegistrationEmailVerification,
  mapRegistrationResult,
  mapSupportRequest,
  normalizePaymentPlan,
  normalizeSupportMessage,
  parsePortalCurrentResource,
  parsePortalCurrentResourceSetupDelivery,
  portalError,
  portalFactor,
  rechargeTrustedActionOrigins,
  registrationEmailVerificationProof,
  requiredEmail,
  requiredText,
  verifiedHuman
} from "./user-portal-parsers";
import {
  createPortalCommerceModelClient,
  createPortalCoinCommerceClient,
  createPortalWalletFirstCommerceClient,
  type PortalCoinCommerceClient,
  type PortalCommerceModelClient,
  type PortalWalletFirstCommerceClient
} from "./commerce";
import {
  createPortalWalletClient,
  type PortalWalletClient
} from "./wallet";
import {
  createPortalRechargeClient,
  type PortalRechargeClient
} from "./recharge";

function endpoint(baseUrl: string, path: string) {
  const normalized = baseUrl.trim().replace(/\/$/, "");
  return `${normalized}${path}`;
}

async function jsonRequest(fetchFn: typeof fetch, url: string, init: RequestInit = {}) {
  const path = new URL(url, typeof window === "undefined" ? "http://localhost" : window.location.origin).pathname;
  const method = (init.method ?? "GET").toUpperCase();
  // LOAD-P1-02: every GET business read is bounded to 15 s — the same bound
  // the auth reads and the wallet/referral clients already have. (LOAD-P1-04
  // first bounded /api/portal/security/current by path; the GET rule now
  // covers it along with access-requests/current, resources/current and
  // payments/current.) Non-GET requests stay bounded only for the auth
  // flows below (30 s): business writes are NOT bounded until each
  // endpoint's retry safety is audited, because aborting a mutation
  // mid-flight can leave its commit ambiguous.
  const bounded = method === "GET" || new Set([
    "/api/portal/session", "/api/portal/password/session", "/api/portal/password/second-factor",
    "/api/portal/registration", "/api/portal/browser-session/logout",
    "/api/portal/access-requests/reset-link"
  ]).has(path);
  const controller = bounded ? new AbortController() : null;
  const forwardAbort = () => controller?.abort(init.signal?.reason);
  if (init.signal?.aborted) forwardAbort();
  else init.signal?.addEventListener("abort", forwardAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const request = async () => {
    const response = await fetchFn(url, {
      ...init,
      signal: controller?.signal ?? init.signal,
      headers: { "Content-Type": "application/json", ...(init.headers ?? {}) }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw portalError(typeof body?.error === "string" ? body.error : "portal request failed");
    }
    return body;
  };
  try {
    if (!controller) return await request();
    // Abort the actual fetch and bound the complete headers/body read. A lost
    // authentication response is surfaced, never retried automatically.
    return await Promise.race([
      request(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          const error = new Error("Portal request timed out.");
          controller.abort(error);
          reject(error);
        }, method === "GET" ? 15_000 : 30_000);
      })
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    init.signal?.removeEventListener("abort", forwardAbort);
  }
}

async function noContentRequest(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit = {},
  unexpectedNoContentResponseError: string
) {
  const response = await fetchFn(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {})
    }
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw portalError(typeof body?.error === "string" ? body.error : "portal request failed");
  }
  if (response.status !== 204) {
    throw portalError(unexpectedNoContentResponseError);
  }
  if ((await response.text()).trim()) {
    throw portalError(unexpectedNoContentResponseError);
  }
}

function portalSessionHeaders(sessionRef: string | undefined) {
  return {
    "X-Portal-Session": requiredText(sessionRef, "用户会话无效。")
  };
}

function fallbackHttpSecurityState(): PortalUserSecurityState {
  return {
    authenticatorBound: false,
    initialAccount: false,
    passkeyEnabled: false,
    passkeyExported: false,
    setupRequired: false
  };
}

// LOAD-P1-04: the fallback flags above, marked so the UI can tell "the
// security read failed" apart from "the server says nothing is bound".
// Hydration degrades to this instead of failing outright; the profile page
// shows the state as temporarily unavailable rather than a false "not bound".
function degradedHttpSecurityState(): PortalUserSecurityState {
  return { ...fallbackHttpSecurityState(), securityDegraded: true };
}

function mapSecurityState(raw: Record<string, unknown> | undefined): PortalUserSecurityState {
  return {
    authenticatorBound: raw?.authenticatorBound === true,
    initialAccount: raw?.initialAccount === true,
    passkeyEnabled: raw?.passkeyEnabled === true,
    passkeyExported: raw?.passkeyExported === true,
    setupRequired: raw?.setupRequired === true
  };
}

function mapPortalAdsConsent(raw: unknown): PortalAdsConsentState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw portalError("广告衡量授权状态无效。");
  }
  const value = raw as Record<string, unknown>;
  const decision = value.decision;
  if (decision !== "unknown" && decision !== "granted" && decision !== "denied") {
    throw portalError("广告衡量授权状态无效。");
  }
  const expectedAdUserData = decision === "unknown" ? null : decision === "granted";
  const updatedAt = value.updatedAt;
  if (
    value.adUserData !== expectedAdUserData
    || value.adPersonalization !== false
    || !(updatedAt === null || (typeof updatedAt === "number" && Number.isSafeInteger(updatedAt) && updatedAt >= 0))
    || ((decision === "unknown") !== (updatedAt === null))
  ) {
    throw portalError("广告衡量授权状态无效。");
  }
  return {
    decision,
    adUserData: expectedAdUserData,
    adPersonalization: false,
    updatedAt: updatedAt as number | null
  };
}

// Flag-on (Cognito) business read routing. BWH /api/portal/* GETs that
// have a Worker read-surface equivalent are translated to the same-origin
// BFF (/api/read/v1/*); everything else (all writes, credential delivery,
// config-derived offers) fails closed locally with no network call, so a
// Cognito session never depends on a BWH cookie/session (no dual
// recognition) and no business write is opened by the identity switch.
export function mapCognitoReadPath(path: string, params: URLSearchParams): string | null {
  // Worker list routes accept only `limit` (wallet ledger and commerce
  // orders also accept their cursor pair); anything else fails closed
  // instead of silently repeating page one.
  const keys = [...params.keys()];
  const limit = params.get("limit");
  const limitOk = limit !== null && /^[1-9]\d{0,2}$/.test(limit) && Number(limit) <= 100;
  const suffix = limitOk ? `?limit=${limit}` : "";
  if (path === "/api/portal/coins/wallet/ledger") {
    if (keys.length === 1 && keys[0] === "limit" && limitOk) {
      return `/api/read/v1/me/wallet/ledger${suffix}`;
    }
    const afterOccurredAt = params.get("afterOccurredAt");
    const afterEntryRef = params.get("afterEntryRef");
    if (keys.length === 3 && limitOk && afterOccurredAt && afterEntryRef
        && !Number.isNaN(Date.parse(afterOccurredAt))
        && new Date(afterOccurredAt).toISOString() === afterOccurredAt
        && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(afterEntryRef)) {
      const query = new URLSearchParams({ limit: limit!, afterOccurredAt, afterEntryRef });
      return `/api/read/v1/me/wallet/ledger?${query.toString()}`;
    }
    return null;
  }
  if (path === "/api/portal/commerce/orders") {
    if (keys.length === 1 && keys[0] === "limit" && limitOk) {
      return `/api/read/v1/me/commerce/orders${suffix}`;
    }
    const afterCreatedAt = params.get("afterCreatedAt");
    const afterOrderRef = params.get("afterOrderRef");
    if (keys.length === 3 && limitOk && afterCreatedAt && afterOrderRef
        && !Number.isNaN(Date.parse(afterCreatedAt))
        && new Date(afterCreatedAt).toISOString() === afterCreatedAt
        && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(afterOrderRef)) {
      const query = new URLSearchParams({ limit: limit!, afterCreatedAt, afterOrderRef });
      return `/api/read/v1/me/commerce/orders?${query.toString()}`;
    }
    return null;
  }
  if (path === "/api/portal/support-requests"
      || /^\/api\/portal\/support-requests\/supt_[a-z0-9]+_[a-z0-9]{6}$/.test(path)) {
    // Support list: limit + keyset cursor + optional status/category/q
    // filters (parameter names pending final alignment with the
    // parallel backend follow-up). Detail: limit + cursor only.
    // Anything else fails closed instead of being silently dropped.
    const isList = path === "/api/portal/support-requests";
    const cursor = params.get("cursor");
    const cursorOk = cursor === null || /^[A-Za-z0-9_-]{1,512}$/.test(cursor);
    const status = params.get("status");
    const category = params.get("category");
    const q = params.get("q");
    const statusOk = status === null || (isList
      && ["OPEN", "IN_PROGRESS", "WAITING_USER", "RESOLVED", "CLOSED"].includes(status));
    const categoryOk = category === null || (isList
      && ["subscription", "client_import", "account_security", "other"].includes(category));
    const qOk = q === null || (isList && q.trim() === q && q.length >= 1
      && [...q].length <= 100 && ![...q].some((ch) => { const code = ch.codePointAt(0) ?? 0; return code < 32 || code === 127; }));
    if (!limitOk || !cursorOk || !statusOk || !categoryOk || !qOk
        || keys.some((key) => !["limit", "cursor", "status", "category", "q"].includes(key))
        || new Set(keys).size !== keys.length) return null;
    const query = new URLSearchParams({ limit: limit! });
    if (cursor) query.set("cursor", cursor);
    if (status) query.set("status", status);
    if (category) query.set("category", category);
    if (q) query.set("q", q);
    return isList
      ? `/api/read/v1/me/support-requests?${query.toString()}`
      : `/api/read/v1/me/support-requests/${path.split("/").pop()}?${query.toString()}`;
  }
  if (path === "/api/portal/notifications"
      || path === "/api/portal/notifications/unread-count") {
    // Notification center (2026-12-28): list is limit + keyset cursor
    // + platform=web (windows/macos version entries for the download
    // pill); unread-count is platform only. Anything else fails closed.
    const isList = path === "/api/portal/notifications";
    const cursor = params.get("cursor");
    const cursorOk = cursor === null || /^[A-Za-z0-9_-]{1,512}$/.test(cursor);
    if (params.get("platform") !== "web" || !cursorOk
        || (isList ? !limitOk : limit !== null || cursor !== null)
        || keys.some((key) => !["limit", "cursor", "platform"].includes(key))
        || new Set(keys).size !== keys.length) return null;
    if (!isList) return "/api/read/v1/me/notifications/unread-count?platform=web";
    const query = new URLSearchParams({ limit: limit!, platform: "web" });
    if (cursor) query.set("cursor", cursor);
    return `/api/read/v1/me/notifications?${query.toString()}`;
  }
  if (keys.some((key) => key !== "limit")) return null;
  switch (path) {
    case "/api/portal/coins/wallet": return "/api/read/v1/me/wallet";
    case "/api/portal/coins/recharge/offers": return "/api/read/v1/recharge/offers";
    case "/api/portal/catalog/offers":
    case "/api/portal/commerce/deferred/offers": return "/api/read/v1/catalog/offers";
    case "/api/portal/commerce/deferred/transitions": return `/api/read/v1/me/deferred/transitions${suffix}`;
    case "/api/portal/coins/recharge/orders": return `/api/read/v1/me/recharge/orders${suffix}`;
    case "/api/portal/referral/profile": return "/api/read/v1/me/referral/profile";
    case "/api/portal/referral/performance": return "/api/read/v1/me/referral/performance";
    case "/api/portal/commerce/plan-switch/state": return "/api/read/v1/me/plan-switch/state";
    default: break;
  }
  let match: RegExpExecArray | null;
  if ((match = /^\/api\/portal\/(?:catalog|commerce\/deferred)\/offers\/([^/]+)$/.exec(path))) {
    return `/api/read/v1/catalog/offers/${match[1]}`;
  }
  if ((match = /^\/api\/portal\/commerce\/orders\/([^/]+)$/.exec(path))) {
    return `/api/read/v1/me/commerce/orders/${match[1]}`;
  }
  if ((match = /^\/api\/portal\/commerce\/deferred\/transitions\/([^/]+)$/.exec(path))) {
    return `/api/read/v1/me/deferred/transitions/${match[1]}`;
  }
  if ((match = /^\/api\/portal\/coins\/recharge\/orders\/([^/]+)$/.exec(path))) {
    return `/api/read/v1/me/recharge/orders/${match[1]}`;
  }
  return null;
}

// Adapt only where the Worker projection is lossless for the existing
// client contract. Other routed reads pass through and the strict client
// parsers fail closed on shape gaps (documented degradation, never BWH).
function adaptCognitoReadBody(path: string, body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const record = body as Record<string, unknown>;
  if (path === "/api/portal/coins/wallet") {
    const wallet = record.wallet as Record<string, unknown> | null;
    const balances = { paidCoins: 0, bonusCoins: 0, rewardCoins: 0 };
    let spendableUnits = 0;
    let heldUnits = 0;
    let pendingUnits: number | null = 0;
    for (const row of Array.isArray(record.balances) ? record.balances : []) {
      const entry = row as Record<string, unknown>;
      const available = Number(entry.availableUnits ?? 0);
      const held = Number(entry.heldUnits ?? 0);
      if (entry.coinType === "paid_coins") balances.paidCoins = available;
      else if (entry.coinType === "bonus_coins") balances.bonusCoins = available;
      else if (entry.coinType === "reward_coins") balances.rewardCoins = available;
      else continue;
      spendableUnits += available;
      heldUnits += held;
      // Server projection is authoritative; absent pendingUnits stays
      // explicitly unavailable (null -> UI "—"), never synthesized 0.
      pendingUnits = pendingUnits === null || typeof entry.pendingUnits !== "number"
        ? null : pendingUnits + entry.pendingUnits;
    }
    return {
      wallet: wallet
        ? {
            status: wallet.status,
            version: Number(wallet.version ?? 0),
            balances,
            spendableUnits,
            heldUnits,
            pendingUnits,
          }
        : {
            status: "not_created", version: 0, balances,
            spendableUnits: 0, heldUnits: 0, pendingUnits: null,
          },
    };
  }
  if (path === "/api/portal/coins/recharge/offers") {
    // Worker catalog projection carries the client contract fields;
    // strip provider/internal fields so the strict parser sees exactly
    // the offer shape. Missing fields stay missing (fail closed).
    const offers = Array.isArray(record.offers) ? record.offers : [];
    return {
      offers: offers.map((row) => {
        const offer = (row ?? {}) as Record<string, unknown>;
        return {
          offerRef: offer.offerRef,
          quoteVersion: offer.quoteVersion,
          paidCoinUnits: offer.paidCoinUnits,
          amountMinor: offer.amountMinor,
          currency: offer.currency,
          currencyExponent: offer.currencyExponent,
          paymentMethods: offer.paymentMethods,
          // Bonus ladder (backend PR #1291): pass the key through
          // only when the Worker emitted it (switch on). Absence
          // stays absence here; the client parser defaults it to 0.
          ...(offer.bonusCoinUnits !== undefined
            ? { bonusCoinUnits: offer.bonusCoinUnits }
            : {}),
        };
      }),
    };
  }
  if (path === "/api/portal/coins/wallet/ledger") {
    // Worker ledger projection -> wallet client contract. Deltas are
    // derived from the operation exactly as the BWH projection did;
    // unknown operations pass through and the strict parser fails closed.
    const deltas = (operation: unknown, amount: number) => {
      switch (operation) {
        case "credit": return [null, null, null, amount];
        case "pending_to_reversed": return [0, -amount, 0, -amount];
        case "available_to_reversed":
        case "available_to_expired":
        case "giftcard_purchase_debit": return [-amount, 0, 0, -amount];
        case "pending_to_available": return [amount, -amount, 0, 0];
        case "available_to_held": return [-amount, 0, amount, 0];
        case "held_to_available": return [amount, 0, -amount, 0];
        case "held_to_consumed":
        case "held_to_expired": return [0, 0, -amount, -amount];
        default: return [null, null, null, null];
      }
    };
    const entries = Array.isArray(record.entries) ? record.entries : [];
    return {
      entries: entries.map((row) => {
        const entry = (row ?? {}) as Record<string, unknown>;
        const amount = Number(entry.amountUnits);
        const [availableDeltaUnits, pendingDeltaUnits, heldDeltaUnits, totalDeltaUnits] =
          deltas(entry.operation, amount);
        return {
          entryRef: entry.entryRef,
          category: entry.operation,
          coinType: entry.coinType,
          amountUnits: entry.amountUnits,
          availableDeltaUnits,
          pendingDeltaUnits,
          heldDeltaUnits,
          totalDeltaUnits,
          relatedOrderRef: entry.orderRef ?? null,
          occurredAt: entry.occurredAt,
        };
      }),
      nextCursor: record.nextCursor ?? null,
    };
  }
  if (path === "/api/portal/referral/profile") {
    const profile = (record.profile ?? {}) as Record<string, unknown>;
    // Preserve the Worker policy/attribution projection; only a genuinely
    // absent field is the contract's explicit "unavailable".
    return { profile: { ...profile,
      policy: profile.policy ?? null,
      attributionDays: profile.attributionDays ?? null } };
  }
  return body;
}

// Flag-on money-write routing (money batch): only the enumerated user
// writes map to the BFF write proxy. Anything else (Admin money
// writes, refund, subscription delivery, malformed body/key) returns null and fails closed locally.
// adsClick attribution has no Worker surface (server-side switch
// off); it must not block the purchase itself.
export function mapCognitoMoneyWrite(
  path: string,
  init: RequestInit,
): { path: string; idempotencyKey: string; body: Record<string, string> } | null {
  let body: unknown;
  try { body = JSON.parse(typeof init.body === "string" ? init.body : ""); }
  catch { return null; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const headerKey = init.headers instanceof Headers
    ? init.headers.get("idempotency-key") ?? ""
    : ((init.headers ?? {}) as Record<string, string>)["Idempotency-Key"]
      ?? ((init.headers ?? {}) as Record<string, string>)["idempotency-key"] ?? "";
  const keyOk = (key: unknown): key is string =>
    typeof key === "string" && /^[A-Za-z0-9._:-]{16,128}$/.test(key);
  const refOk = (value: unknown): value is string =>
    typeof value === "string" && value.length >= 1 && value.length <= 128;
  const keys = Object.keys(record).sort().join(",");
  if (path === "/api/portal/commerce/checkout-preview" && keys === "offerRef"
      && refOk(record.offerRef)) {
    // Preview has no caller key; each preview mints a fresh quote.
    return {
      path: "/api/write/v1/me/checkout/quote",
      idempotencyKey: `quote-${crypto.randomUUID()}`,
      body: { offerRef: record.offerRef },
    };
  }
  if (path === "/api/portal/commerce/orders"
      && (keys === "quoteRef" || keys === "adsClick,quoteRef")
      && refOk(record.quoteRef) && keyOk(headerKey)) {
    return {
      path: "/api/write/v1/me/checkout/confirm",
      idempotencyKey: headerKey,
      body: { quoteRef: record.quoteRef },
    };
  }
  const cancel = /^\/api\/portal\/commerce\/orders\/([^/]+)\/cancel$/.exec(path);
  if (cancel && keys === "" && refOk(cancel[1]) && keyOk(headerKey)) {
    return {
      path: "/api/write/v1/me/checkout/cancel",
      idempotencyKey: headerKey,
      body: { orderRef: cancel[1] },
    };
  }
  if (path === "/api/portal/referral/link" && keys === "") {
    return {
      path: "/api/write/v1/me/referral/link",
      idempotencyKey: `referral-${crypto.randomUUID()}`,
      body: {},
    };
  }
  if (path === "/api/portal/coins/recharge/orders"
      && (keys === "idempotencyKey,offerRef"
        || keys === "idempotencyKey,offerRef,paymentMethod")
      && refOk(record.offerRef) && keyOk(record.idempotencyKey)
      && (record.paymentMethod === undefined
        || record.paymentMethod === "alipay"
        || record.paymentMethod === "wechat_pay")) {
    // paymentMethod (2026-12-16): the wallet Alipay/WeChat switch
    // rides the create body to the Worker, which accepts exactly
    // alipay|wechat_pay; anything else fails closed here instead of
    // silently creating a default-channel order.
    return {
      path: "/api/write/v1/me/recharge/orders",
      idempotencyKey: record.idempotencyKey,
      body: {
        offerRef: record.offerRef,
        ...(record.paymentMethod !== undefined
          ? { paymentMethod: record.paymentMethod }
          : {}),
      },
    };
  }
  const supportCreateKeys = keys === "" ? [] : keys.split(",");
  if (path === "/api/portal/support-requests"
      && supportCreateKeys.includes("category")
      && supportCreateKeys.includes("message")
      && supportCreateKeys.every((key) => ["category", "clientTarget", "contactEmail",
        "message", "platform", "relatedOrderId", "relatedOrderKind", "title", "urgency"].includes(key))
      && ["subscription", "client_import", "account_security", "other"].includes(record.category as string)
      && typeof record.message === "string"
      && [...record.message.replace(/\s+/gu, " ").trim()].length >= 6
      && [...record.message.replace(/\s+/gu, " ").trim()].length <= 1200
      && (record.clientTarget === undefined
        || record.clientTarget === "clash" || record.clientTarget === "karing")
      && (record.title === undefined || (typeof record.title === "string"
        && [...record.title.replace(/\s+/gu, " ").trim()].length >= 6
        && [...record.title.replace(/\s+/gu, " ").trim()].length <= 100))
      && (record.platform === undefined
        || ["windows", "macos", "android", "ios", "other"].includes(record.platform as string))
      && (record.urgency === undefined
        || ["general", "urgent", "critical"].includes(record.urgency as string))
      && (record.contactEmail === undefined || (typeof record.contactEmail === "string"
        && record.contactEmail.length <= 254
        && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.contactEmail)))
      && (record.relatedOrderId === undefined
        || (typeof record.relatedOrderId === "string"
          && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(record.relatedOrderId)))
      && (record.relatedOrderKind === undefined
        || record.relatedOrderKind === "commerce"
        || record.relatedOrderKind === "recharge")
      && (record.relatedOrderKind === undefined || record.relatedOrderId !== undefined)
      && keyOk(headerKey)) {
    // Support create: body keys exactly as the Worker contract
    // (PR #1116 optional title/platform/urgency/contactEmail); the
    // caller's per-draft idempotency key forwards so a retry replays
    // instead of duplicating the ticket.
    const body: Record<string, string> = {
      category: record.category as string,
      message: record.message.replace(/\s+/gu, " ").trim(),
    };
    if (record.clientTarget !== undefined) body.clientTarget = record.clientTarget as string;
    if (record.title !== undefined) {
      body.title = (record.title as string).replace(/\s+/gu, " ").trim();
    }
    if (record.platform !== undefined) body.platform = record.platform as string;
    if (record.urgency !== undefined) body.urgency = record.urgency as string;
    if (record.contactEmail !== undefined) body.contactEmail = record.contactEmail as string;
    // Related order (0024): identifier only; the Worker verifies the
    // order belongs to the creator before writing the ticket.
    if (record.relatedOrderId !== undefined) body.relatedOrderId = record.relatedOrderId as string;
    if (record.relatedOrderKind !== undefined) body.relatedOrderKind = record.relatedOrderKind as string;
    return {
      path: "/api/write/v1/me/support-requests",
      idempotencyKey: headerKey,
      body,
    };
  }
  const supportReply = /^\/api\/portal\/support-requests\/(supt_[a-z0-9]+_[a-z0-9]{6})\/messages$/.exec(path);
  if (supportReply && keys === "message"
      && typeof record.message === "string"
      && [...record.message.replace(/\s+/gu, " ").trim()].length >= 6
      && [...record.message.replace(/\s+/gu, " ").trim()].length <= 1200
      && keyOk(headerKey)) {
    return {
      path: `/api/write/v1/me/support-requests/${supportReply[1]}/messages`,
      idempotencyKey: headerKey,
      body: { message: record.message.replace(/\s+/gu, " ").trim() },
    };
  }
  if (path === "/api/portal/giftcard/redeem"
      && keys === "channel,code"
      && typeof record.code === "string"
      && /^[A-Za-z0-9_-]{32}$/.test(record.code)
      && record.channel === "web") {
    // Redemption is idempotent by code on the Worker (replaying one's
    // own code returns the original redemption), so a fresh key per
    // attempt cannot double-credit. The Worker write gate stays
    // default-off; while off this answers 503 and the UI shows the
    // feature as not enabled.
    return {
      path: "/api/write/v1/me/giftcard/redeem",
      idempotencyKey: `giftcard-${crypto.randomUUID()}`,
      body: { code: record.code, channel: "web" },
    };
  }
  if (path === "/api/portal/giftcard/gift-email"
      && keys === "code,email,message"
      && typeof record.code === "string"
      && /^[A-Za-z0-9_-]{32}$/.test(record.code)
      && typeof record.email === "string"
      && record.email.length >= 3 && record.email.length <= 254
      && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)
      && typeof record.message === "string"
      && record.message.length <= 200
      // eslint-disable-next-line no-control-regex
      && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(record.message)) {
    // Gift email (2026-12-14): email is an optional delivery channel
    // for a held card's claim link, never a claim restriction. The
    // Worker fails closed 503 email_not_configured until a mail
    // provider is configured; nothing is charged either way.
    return {
      path: "/api/write/v1/me/giftcard/gift-email",
      idempotencyKey: `giftcard-${crypto.randomUUID()}`,
      body: { code: record.code, email: record.email, message: record.message },
    };
  }
  if (path === "/api/portal/giftcard/purchase"
      && keys === "offerRef,themeId"
      && refOk(record.offerRef)
      && typeof record.themeId === "string"
      && /^[a-z][a-z0-9-]{0,63}$/.test(record.themeId)
      && keyOk(headerKey)) {
    // Mall purchase (2026-12-14): paid Coins only, buyer cannot
    // redeem. Unlike redeem/gift-email the caller's Idempotency-Key
    // forwards verbatim: a retry of the same confirm must replay the
    // original purchase, never charge twice.
    return {
      path: "/api/write/v1/me/giftcard/purchase",
      idempotencyKey: headerKey,
      body: { offerRef: record.offerRef, themeId: record.themeId },
    };
  }
  // Notification read marks (2026-12-28): body is exactly the view
  // parameter {platform:"web"} — read-all only marks rows visible in
  // that view, so the platform must forward or version entries stay
  // unread. Anything else fails closed.
  const notificationRead = /^\/api\/portal\/notifications\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})\/read$/.exec(path);
  if (notificationRead && keys === "platform" && record.platform === "web" && keyOk(headerKey)) {
    return {
      path: `/api/write/v1/me/notifications/${notificationRead[1]}/read`,
      idempotencyKey: headerKey,
      body: { platform: "web" },
    };
  }
  if (path === "/api/portal/notifications/read-all"
      && keys === "platform" && record.platform === "web" && keyOk(headerKey)) {
    return {
      path: "/api/write/v1/me/notifications/read-all",
      idempotencyKey: headerKey,
      body: { platform: "web" },
    };
  }
  const giftReissue = /^\/api\/portal\/giftcard\/my-gifts\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})\/reissue$/.exec(path);
  if (giftReissue && keys === "" && keyOk(headerKey)) {
    // Reissue mints a fresh claim link and invalidates the old one;
    // the caller's key forwards so a retry replays the same new link.
    return {
      path: `/api/write/v1/me/giftcard/my-gifts/${giftReissue[1]}/reissue`,
      idempotencyKey: headerKey,
      body: {},
    };
  }
  return null;
}

// Worker checkout writes answer 201 (new quote/order) or 200
// (idempotent replay) with {error:{code,message}} failures; the
// commerce client contract expects preview 200, confirm 201 and
// {error:{code,retryable}}. Normalize at this gate so a created
// quote/order is an explicit success and a domain rejection is an
// explicit failure, never the generic "result unconfirmed".
const CHECKOUT_ERROR_CODE_MAP: Record<string, string> = {
  business_write_unavailable: "commerce_unavailable",
  business_write_not_enabled: "commerce_unavailable",
  business_write_gate_mismatch: "commerce_unavailable",
  checkout_isolation_required: "commerce_unavailable",
  write_proxy_not_configured: "commerce_unavailable",
  write_proxy_upstream_failed: "commerce_unavailable",
  business_unavailable: "commerce_unavailable",
  invalid_idempotency_key: "idempotency_key_required",
  order_not_found: "commerce_not_found",
  checkout_reconciliation_required: "reconciliation_required",
  checkout_not_confirmed: "reconciliation_required",
  wallet_unavailable: "wallet_not_active",
  invalid_body: "commerce_request_invalid",
  invalid_ref: "commerce_request_invalid",
  unauthorized: "commerce_session_invalid",
  checkout_identity_required: "commerce_session_invalid",
  checkout_identity_changed: "commerce_session_invalid",
  checkout_actor_denied: "commerce_session_invalid",
};
const CHECKOUT_KNOWN_ERROR_CODES = new Set([
  "cancel_window_closed", "capture_in_progress", "commerce_not_found",
  "commerce_rate_limited", "commerce_request_invalid",
  "commerce_session_invalid", "commerce_unavailable",
  "idempotency_key_required", "idempotency_key_reused",
  "insufficient_coins", "offer_unavailable",
  "plan_switch_already_scheduled", "plan_switch_application_pending",
  "plan_switch_authority_mode_unsupported",
  "plan_switch_authority_row_present",
  "plan_switch_commerce_model_unsupported",
  "plan_switch_credit_exceeds_price", "plan_switch_precheck_unavailable",
  "plan_switch_state_changed", "plan_switch_upgrade_window_closed",
  "plan_switch_cycle_misaligned", "quote_expired", "quote_stale",
  "reconciliation_required", "deferred_transition_conflict",
  "wallet_first_deferred_required", "wallet_not_active",
]);
const CHECKOUT_RETRYABLE_CODES = new Set([
  "capture_in_progress", "commerce_rate_limited", "commerce_unavailable",
]);

async function normalizeCheckoutWriteResponse(
  writePath: string,
  response: Response,
): Promise<Response> {
  const text = await response.text().catch(() => "");
  const jsonHeaders = { "content-type": "application/json" };
  if (response.ok) {
    const status = writePath.endsWith("/checkout/quote") ? 200
      : writePath.endsWith("/checkout/confirm") ? 201
      : response.status;
    return new Response(text, { status, headers: jsonHeaders });
  }
  let rawCode: unknown = null;
  try {
    const body = JSON.parse(text) as { error?: unknown };
    rawCode = typeof body.error === "string" ? body.error
      : (body.error as { code?: unknown } | null)?.code;
  } catch { /* non-JSON upstream failure maps by status below */ }
  const mapped = typeof rawCode === "string"
    ? CHECKOUT_ERROR_CODE_MAP[rawCode]
      ?? (CHECKOUT_KNOWN_ERROR_CODES.has(rawCode) ? rawCode : null)
    : null;
  const code = mapped
    ?? (response.status >= 500 ? "commerce_unavailable" : "commerce_request_invalid");
  return new Response(
    JSON.stringify({ error: { code, retryable: CHECKOUT_RETRYABLE_CODES.has(code) } }),
    { status: response.status, headers: jsonHeaders },
  );
}

export function createHttpUserPortalClient(
  options: HttpUserPortalClientOptions = {}
): UserPortalClient & {
  commerce: PortalCoinCommerceClient;
  commerceModel: PortalCommerceModelClient;
  fetchCurrentResource: (input: { sessionRef: string }) => Promise<PortalCurrentResource>;
  createCurrentResourceSetup: (input: {
    sessionRef: string;
    idempotencyKey: string;
  }) => Promise<PortalCurrentResourceSetupDelivery>;
  acknowledgeCurrentResourceSetup: (input: {
    sessionRef: string;
    handoffRef: string;
  }) => Promise<void>;
  walletFirstCommerce: PortalWalletFirstCommerceClient;
  wallet: PortalWalletClient;
  referral: PortalReferralClient;
  giftcard: PortalGiftcardClient;
  support: PortalSupportClient;
  notifications: PortalNotificationsClient;
  recharge: PortalRechargeClient;
  adsConsent: PortalAdsConsentClient;
} {
  const baseUrl = options.baseUrl ?? "";
  const fetchFn = createPortalBrowserFetch(options.fetchFn ?? fetch);
  const now = options.now ?? (() => new Date());
  const rechargeActionOrigins = rechargeTrustedActionOrigins(options);

  // Identity sync-cut: flag on = Cognito is login authority and reads
  // go through the same-origin BFF; no BWH session is created (no dual
  // recognition). Flag off (default) = existing BWH paths untouched.
  const cognitoEnabled = options.cognitoLoginEnabled ?? isPortalCognitoLoginEnabled();
  const cognitoLogin = options.cognitoLogin
    ?? ((email: string, password: string) => portalCognitoLogin(email, password, options.fetchFn ?? fetch));
  const cognitoRefresh = options.cognitoRefresh ?? refreshPortalSession;
  const cognitoRead = options.cognitoReadFetch
    ?? ((path: string, accessToken: string) => portalReadFetch(path, accessToken, options.fetchFn ?? fetch));
  const cognitoWrite = options.cognitoWriteFetch
    ?? ((path: string, accessToken: string, idempotencyKey: string, body: Record<string, string | number>) =>
      portalWriteFetch(path, accessToken, idempotencyKey, body, options.fetchFn ?? fetch));
  const cognitoAssistant = options.cognitoAssistantFetch
    ?? ((path: string, accessToken: string,
      body: { messages: Array<{ role: "user" | "assistant"; text: string }> },
      signal?: AbortSignal) =>
      portalAssistantFetch(path, accessToken, body, signal, options.fetchFn ?? fetch));
  const cognitoGiftcardMyGifts = options.cognitoGiftcardMyGiftsFetch
    ?? ((path: string, accessToken: string) =>
      portalGiftcardMyGiftsFetch(path, accessToken, options.fetchFn ?? fetch));
  const cognitoSignUp = options.cognitoSignUp
    ?? ((email: string, password: string) => portalCognitoSignUp(email, password, options.fetchFn ?? fetch));
  const cognitoConfirmSignUp = options.cognitoConfirmSignUp
    ?? ((email: string, code: string) => portalCognitoConfirmSignUp(email, code, options.fetchFn ?? fetch));
  const cognitoResendCode = options.cognitoResendCode
    ?? ((email: string) => portalCognitoResendCode(email, options.fetchFn ?? fetch));
  const cognitoCompleteTotp = options.cognitoCompleteTotp ?? completePortalCognitoTotpChallenge;
  const cognitoAssociateTotp = options.cognitoAssociateTotp
    ?? ((accessToken: string) => portalCognitoAssociateTotp(accessToken, options.fetchFn ?? fetch));
  const cognitoVerifyTotp = options.cognitoVerifyTotp
    ?? ((accessToken: string, code: string) => portalCognitoVerifyTotp(accessToken, code, options.fetchFn ?? fetch));
  const cognitoMfaEnabled = options.cognitoMfaEnabled
    ?? ((accessToken: string) => portalCognitoMfaEnabled(accessToken, options.fetchFn ?? fetch));
  const cognitoForgotPassword = options.cognitoForgotPassword
    ?? ((email: string) => portalCognitoForgotPassword(email, options.fetchFn ?? fetch));
  const cognitoConfirmForgotPassword = options.cognitoConfirmForgotPassword
    ?? ((email: string, code: string, newPassword: string) =>
      portalCognitoConfirmForgotPassword(email, code, newPassword, options.fetchFn ?? fetch));
  const cognitoChangePassword = options.cognitoChangePassword
    ?? ((accessToken: string, previousPassword: string, proposedPassword: string) =>
      portalCognitoChangePassword(accessToken, previousPassword, proposedPassword, options.fetchFn ?? fetch));
  let pendingMfaEmail: string | null = null;
  const cognitoStoredEmail = options.cognitoStoredEmail ?? readStoredPortalCognitoEmail;
  const cognitoClear = options.cognitoClearSession ?? clearPortalCognitoSession;

  // Non-credential local marker so existing panels can address the
  // sub-clients; it is never sent anywhere (the gate fetch below strips
  // the session header by construction and main-client methods are
  // gated before any BWH call). No BWH session exists in flag-on mode.
  const COGNITO_SESSION_REF = "cognito_read_only";
  let cognitoToken: { accessToken: string; expiresAtMs: number } | null = null;
  let cognitoEmail: string | null = null;

  function cognitoUnavailable(): never {
    throw portalError("该功能在新登录方式下暂不可用。");
  }

  async function cognitoAccessToken(): Promise<string> {
    if (cognitoToken && cognitoToken.expiresAtMs > now().getTime() + 30_000) {
      return cognitoToken.accessToken;
    }
    const email = cognitoEmail ?? cognitoStoredEmail();
    if (!email) throw portalError("登录状态已失效，请重新登录。");
    cognitoToken = await cognitoRefresh(email);
    cognitoEmail = email;
    return cognitoToken.accessToken;
  }

  async function cognitoReadJson(path: string): Promise<Record<string, unknown>> {
    const response = await cognitoRead(path, await cognitoAccessToken());
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw portalError("数据读取失败，请稍后重试。");
    return (body && typeof body === "object" && !Array.isArray(body)
      ? body : {}) as Record<string, unknown>;
  }

  async function cognitoSubscriptionWrite(
    path: string, idempotencyKey: string, body: Record<string, string>,
  ) {
    const response = await cognitoWrite(
      path, await cognitoAccessToken(), idempotencyKey, body);
    const payload = await response.json().catch(() => ({})) as {
      request?: Record<string, unknown>; error?: unknown;
    };
    if (!response.ok || !payload.request) {
      throw portalError(payload.error === "subscription_not_active"
        ? "当前套餐未开通或已到期，无法生成订阅链接。"
        : "订阅链接操作失败，请稍后重试。");
    }
    return mapAccessRequest(payload.request as never);
  }

  async function cognitoProvisionRegistration(
    email: string,
    token: { accessToken: string; expiresAtMs: number },
  ): Promise<void> {
    // Deterministic key: retries/resume of the same registration reuse
    // one idempotency key; the server provision itself is idempotent.
    const digest = await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(email.trim().toLowerCase()));
    const hex = [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const response = await cognitoWrite(
      "/api/write/v1/me/registration/provision",
      token.accessToken,
      `registration-provision-${hex.slice(0, 48)}`,
      { email },
    );
    if (!response.ok) throw portalError("注册建档失败，请稍后登录重试。");
  }

  // Fetch handed to the commerce/wallet/referral/recharge/giftcard/support
  // sub-clients in flag-on mode. Mapped GETs go to the BFF read proxy;
  // the enumerated user money writes go to the BFF write proxy (Worker
  // production gate);
  // every other write/read gets a local 503 and never reaches the
  // network. No BWH fallback, no dual write. Worker write responses
  // pass through; strict client parsers fail closed where the Worker
  // projection does not yet cover the BWH shape.
  const cognitoGateFetch: typeof fetch = async (input, init = {}) => {
    const unavailable = () => new Response(
      JSON.stringify({ error: "business_unavailable" }),
      { status: 503, headers: { "content-type": "application/json" } },
    );
    const method = (init.method ?? "GET").toUpperCase();
    const url = new URL(String(input), "http://localhost");
    if (method === "POST" && url.pathname === "/api/portal/support-assistant/respond") {
      // AI support assistant chat: exact path, strict history shape
      // (user/assistant text turns only, bounded), Bearer <redacted> the
      // BFF write surface. No Idempotency-Key (not a business write),
      // no account identifier ever leaves the browser.
      let parsed: unknown = null;
      try {
        parsed = typeof init.body === "string" ? JSON.parse(init.body) : null;
      } catch { parsed = null; }
      const messages = (parsed as { messages?: unknown } | null)?.messages;
      const valid = Array.isArray(messages)
        && messages.length >= 1 && messages.length <= 20
        && Object.keys(parsed as Record<string, unknown>).length === 1
        && messages.every((message) => {
          if (!message || typeof message !== "object" || Array.isArray(message)) return false;
          const record = message as Record<string, unknown>;
          return Object.keys(record).length === 2
            && (record.role === "user" || record.role === "assistant")
            && typeof record.text === "string"
            && [...record.text.trim()].length >= 1
            && [...record.text.trim()].length <= 2000;
        })
        && (messages[messages.length - 1] as { role?: unknown }).role === "user";
      if (!valid) {
        return new Response(
          JSON.stringify({ error: { code: "invalid_body" } }),
          { status: 400, headers: { "content-type": "application/json" } },
        );
      }
      return cognitoAssistant(
        PORTAL_ASSISTANT_PATH,
        await cognitoAccessToken(),
        { messages: messages as Array<{ role: "user" | "assistant"; text: string }> },
        init.signal ?? undefined,
      );
    }
    if (method === "POST") {
      const mappedWrite = mapCognitoMoneyWrite(url.pathname, init);
      if (!mappedWrite) return unavailable();
      const writeResponse = await cognitoWrite(
        mappedWrite.path, await cognitoAccessToken(),
        mappedWrite.idempotencyKey, mappedWrite.body);
      return mappedWrite.path.startsWith("/api/write/v1/me/checkout/")
        ? normalizeCheckoutWriteResponse(mappedWrite.path, writeResponse)
        : writeResponse;
    }
    if (method === "GET" && url.pathname === "/api/portal/giftcard/my-gifts"
        && [...url.searchParams.keys()].length === 0) {
      // My-gifts list: a GET on the BFF write surface (purchase
      // backend owns it there), Bearer only, no Idempotency-Key.
      return cognitoGiftcardMyGifts(
        PORTAL_GIFTCARD_MY_GIFTS_PATH, await cognitoAccessToken());
    }
    if (method !== "GET") return unavailable();
    // Commerce model is config-derived and deliberately not on the Worker
    // read surface; legacy is the read-only degradation that lets the
    // authenticated shell hydrate. Writes remain closed either way.
    if (url.pathname === "/api/portal/commerce/model") {
      return new Response(JSON.stringify({ commerceModel: "legacy" }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    const mapped = mapCognitoReadPath(url.pathname, url.searchParams);
    if (!mapped) return unavailable();
    const response = await cognitoRead(mapped, await cognitoAccessToken());
    if (!response.ok) return response;
    const body = await response.json().catch(() => null);
    return new Response(JSON.stringify(adaptCognitoReadBody(url.pathname, body)), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  const subClientFetch = cognitoEnabled ? cognitoGateFetch : fetchFn;

  async function cognitoSessionFromToken(
    email: string,
    token: { accessToken: string; expiresAtMs: number },
  ): Promise<PortalSession> {
    const response = await cognitoRead("/api/read/v1/me", token.accessToken);
    if (!response.ok) throw portalError("登录状态确认失败，请重新登录。");
    const body = (await response.json().catch(() => ({}))) as {
      account?: { id?: unknown; status?: unknown };
    };
    const accountId = typeof body.account?.id === "string" ? body.account.id : "";
    if (!accountId || body.account?.status !== "active") {
      throw portalError("登录状态确认失败，请重新登录。");
    }
    cognitoToken = token;
    cognitoEmail = email;
    return {
      status: "authenticated_preview",
      sessionRef: COGNITO_SESSION_REF,
      expiresAt: new Date(token.expiresAtMs).toISOString(),
      userRef: accountId,
      displayName: email,
      authMode: "password",
      registeredAt: now().toISOString(),
      safety: { noAdminApi: true, noPublicAuthActivated: true, noRawPasswordReturned: true },
    };
  }

  async function createSession(
    accountId: string,
    code: string,
    mode: PortalAuthMode,
    humanVerification: PortalHumanVerificationInput
  ): Promise<PortalSession> {
    const sessionBody = await withPortalAuthLock(() => jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/session"), {
      method: "POST",
      body: JSON.stringify({ accountId, code, humanVerification })
    }));
    const session = sessionBody.session ?? {};
    return { ...readCookieSession(session), authMode: mode };
  }

  function passwordFlowError(
    error: unknown,
    fallback: string,
    context: "forgot" | "changePassword" = "forgot",
  ): Error {
    const message = error instanceof Error ? error.message : String(error);
    // Preserve the Cognito exception name (+ history detail) on
    // error.code so the form layer can localize zh/en and detect
    // attempt-limit refusals; the message itself stays plain zh.
    const mapped = (zhMessage: string, forceCode?: string): Error => {
      const err = portalError(zhMessage) as Error & { code?: string };
      const type = forceCode ?? /([A-Za-z]+Exception)/.exec(message)?.[1];
      // Anti-enumeration: in the forgot context an unregistered or
      // unconfirmed email must carry no code the form could use to
      // tell it apart from a wrong code.
      if (type && !(context === "forgot"
        && (type === "UserNotFoundException" || type === "UserNotConfirmedException"))) {
        err.code = /used recently|previously used/i.test(message)
          ? `${type} used recently`
          : type;
      }
      return err;
    };
    if (context === "forgot"
      && (message.includes("UserNotFoundException")
        || message.includes("UserNotConfirmedException"))) {
      return mapped("验证码不正确，请核对后重试。", "CodeMismatchException");
    }
    if (message.includes("LimitExceededException")
      || message.includes("TooManyFailedAttemptsException")
      || message.includes("TooManyRequestsException")) {
      // ForgotPassword + ConfirmForgotPassword share one per-account
      // quota that can take ~1 hour to recover; say so plainly and
      // note the old password still works until the reset succeeds.
      return mapped(context === "forgot"
        ? "操作次数过多：发送验证码和验证验证码共用次数限额，可能需要等待约 1 小时后再试。等待期间请勿连续点击；重置成功前，旧密码仍可登录。"
        : "操作过于频繁，请稍后再试。");
    }
    if (message.includes("CodeMismatchException")) {
      return mapped("验证码不正确，请核对后重试。");
    }
    if (message.includes("ExpiredCodeException")) {
      return mapped("验证码已过期，请重新发送。");
    }
    if (message.includes("InvalidPasswordException")) {
      if (/used recently|previously used/i.test(message)) {
        return mapped("新密码不能与最近使用过的密码相同，请换一个新密码。");
      }
      return mapped("新密码不符合要求：至少 8 位，包含大写字母、数字和符号。");
    }
    if (message.includes("NotAuthorizedException")) {
      return mapped(context === "changePassword"
        ? "当前密码不正确。"
        : "验证码不正确或已过期，请重新发送后再试。");
    }
    if (message.includes("UserNotConfirmedException")) return mapped("邮箱尚未验证，请先完成注册验证。");
    return mapped(fallback);
  }

  return {
    cognitoMode: cognitoEnabled,
    async restoreSession() {
      if (cognitoEnabled) {
        const email = cognitoStoredEmail();
        if (!email) return null;
        try {
          return await cognitoSessionFromToken(email, await cognitoRefresh(email));
        } catch {
          cognitoClear();
          return null;
        }
      }
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/browser-session"), { method: "GET" });
      if (!Object.hasOwn(body, "session")) throw portalError("Portal session is invalid.");
      return body.session === null ? null : readCookieSession(body.session);
    },
    async logout(input) {
      if (cognitoEnabled) {
        cognitoToken = null;
        cognitoEmail = null;
        cognitoClear();
        return;
      }
      await withPortalAuthLock(async () => {
        const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/browser-session/logout"), {
          method: "POST", headers: portalSessionHeaders(input.sessionRef), body: "{}",
        });
        if (body.loggedOut !== true) throw portalError("Logout was not confirmed.");
      });
    },
    commerce: createPortalCoinCommerceClient({ fetchFn: subClientFetch }),
    commerceModel: createPortalCommerceModelClient({ fetchFn: subClientFetch }),
    walletFirstCommerce: createPortalWalletFirstCommerceClient({ fetchFn: subClientFetch }),
    wallet: createPortalWalletClient({ fetchFn: subClientFetch }),
    referral: createPortalReferralClient({ fetchFn: subClientFetch }),
    giftcard: createPortalGiftcardClient({
      fetchFn: subClientFetch,
      // Public face previews have neither a session nor an authenticated write route.
      previewFetch: (input, init) => (options.fetchFn ?? fetch)(portalBffPath(String(input)), init),
    }),
    support: createPortalSupportClient({ fetchFn: subClientFetch }),
    // Lazy: the notification client rides its own chunk, loaded on
    // first bell use, so it stays out of the first-screen entry JS
    // (P1-01 budget). The wrapper is stateless per call.
    notifications: (() => {
      const load = async () => (await import("./notifications/notifications-client"))
        .createPortalNotificationsClient({ fetchFn: subClientFetch });
      return {
        list: async (input) => (await load()).list(input),
        unreadCount: async (input) => (await load()).unreadCount(input),
        markRead: async (input) => (await load()).markRead(input),
        markAllRead: async (input) => (await load()).markAllRead(input),
      };
    })(),
    recharge: createPortalRechargeClient({
      baseUrl,
      fetchFn: subClientFetch,
      trustedActionOriginsByAdapter: rechargeActionOrigins,
    }),
    adsConsent: {
      async getConsent(input) {
        if (cognitoEnabled) {
          const body = await cognitoReadJson("/api/read/v1/me/ads-consent");
          const consent = body.consent as Record<string, unknown> | null;
          return mapPortalAdsConsent(consent ?? {
            decision: "unknown", adUserData: null,
            adPersonalization: false, updatedAt: null,
          });
        }
        const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/ads-consent"), {
          method: "GET",
          headers: portalSessionHeaders(input.sessionRef)
        });
        return mapPortalAdsConsent(body.consent);
      },
      async setConsent(input) {
        if (cognitoEnabled) {
          // Account consent write surface (backend PR #1138): the
          // Worker resolves the account from the Cognito Bearer
          // binding, so the body carries only the decision. Each
          // explicit user choice mints a fresh Idempotency-Key for
          // the BFF; the Worker upsert itself is idempotent, so a
          // retry after a failed save cannot corrupt the state.
          const decision = input.adUserData ? "granted" : "denied";
          const response = await cognitoWrite(
            "/api/write/v1/me/ads-consent",
            await cognitoAccessToken(),
            `ads-consent-${crypto.randomUUID()}`,
            { decision },
          );
          const body = await response.json().catch(() => ({})) as Record<string, unknown>;
          if (!response.ok) throw portalError("广告衡量授权保存失败，请重试。");
          const rawConsent = body.consent
            ?? (typeof body.decision === "string" ? body : null);
          if (rawConsent !== null && rawConsent !== undefined) {
            const consent = mapPortalAdsConsent(rawConsent);
            if (consent.decision !== decision) {
              throw portalError("广告衡量授权保存失败，请重试。");
            }
            return consent;
          }
          // No consent projection in the write response: confirm the
          // saved state with a read-back before reporting success.
          const readBack = await cognitoReadJson("/api/read/v1/me/ads-consent");
          const consent = mapPortalAdsConsent(readBack.consent);
          if (consent.decision !== decision) {
            throw portalError("广告衡量授权保存失败，请重试。");
          }
          return consent;
        }
        const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/ads-consent"), {
          method: "POST",
          headers: portalSessionHeaders(input.sessionRef),
          body: JSON.stringify({ adUserData: input.adUserData })
        });
        return mapPortalAdsConsent(body.consent);
      }
    },
    desktopLogin: {
      async confirm(input) {
        // Desktop web-login confirm (contract 2026-12-22). Cognito
        // surface only: the Bearer token is the authorization, and
        // the backend re-verifies binding + active account before
        // minting the one-time code. Flag-off backends answer 503
        // desktop_login_unavailable, surfaced as a plain retry error.
        if (!cognitoEnabled) {
          throw portalError("桌面客户端网页登录暂不可用，请稍后再试。");
        }
        const response = await cognitoWrite(
          "/api/write/v1/desktop-login/confirm",
          await cognitoAccessToken(),
          input.idempotencyKey ?? `desktop-login-${crypto.randomUUID()}`,
          {
            state: input.state,
            codeChallenge: input.codeChallenge,
            redirectPort: input.redirectPort,
            email: input.email,
          },
        );
        const body = await response.json().catch(() => ({})) as {
          code?: unknown; expiresAtMs?: unknown;
        };
        if (!response.ok
          || typeof body.code !== "string"
          || !/^[A-Za-z0-9_-]{16,128}$/u.test(body.code)
          || typeof body.expiresAtMs !== "number"
          || !Number.isFinite(body.expiresAtMs)) {
          throw portalError("桌面客户端登录确认失败，请回到桌面客户端重新发起。");
        }
        return { code: body.code, expiresAtMs: body.expiresAtMs };
      }
    },
    async issueHumanChallenge(input = {}) {
      if (cognitoEnabled) {
        // Cognito SRP is the login authority; the BWH challenge endpoint
        // is not called. Local math keeps the existing UI check shape.
        const left = 2 + Math.floor(Math.random() * 8);
        const right = 2 + Math.floor(Math.random() * 8);
        return {
          challengeId: `local-math-v1:${left}+${right}`,
          prompt: `${left} + ${right} = ?`,
          answer: String(left + right),
          expiresInSeconds: 300,
          issuedAt: now().toISOString(),
          safety: { noAdminApi: true, noPublicAdmin: true, noRawAnswerReturned: true },
        };
      }
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/human-challenges"), {
        method: "POST",
        body: JSON.stringify({ scope: input.scope ?? "portal_login" })
      });
      return mapBackendHumanChallenge(body.challenge ?? {}, now);
    },

    async requestEmailCode(input) {
      verifiedHuman(input.humanVerification);
      requiredEmail(input.email);
      if (input.purpose !== "login") {
        throw portalError("邮箱验证码用途无效。");
      }
      throw portalError("邮箱验证码登录尚未启用。");
    },

    async requestRegistrationEmailVerification(input) {
      if (cognitoEnabled) {
        const email = requiredEmail(input.email);
        const password = requiredText(input.password, "请输入密码。");
        try {
          await cognitoSignUp(email, password);
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message.includes("UsernameExistsException")) {
            // Anti-enumeration: same outward result; resend best-effort
            // (already-confirmed accounts simply get no code).
            await cognitoResendCode(email).catch(() => undefined);
          } else if (message.includes("InvalidPasswordException")) {
            throw portalError("密码不符合要求，请按规则重新设置。");
          } else if (message.includes("InvalidParameterException")) {
            throw portalError("邮箱或密码格式无效。");
          } else {
            throw portalError("验证码发送失败，请稍后重试。");
          }
        }
        return {
          status: "requested" as const,
          verificationRef: email,
          expiresInSeconds: 86400,
          safety: {
            noAdminApi: true as const,
            noAccountCreated: true as const,
            noPublicAuthActivated: true as const,
            noRawCodeReturned: true as const,
            noRawEmailReturned: true as const
          }
        };
      }
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/registration/email-verification"), {
        method: "POST",
        body: JSON.stringify({
          email: requiredEmail(input.email)
        })
      });
      return mapRegistrationEmailVerification(body);
    },

    async registerTrialAccount(input) {
      if (cognitoEnabled) {
        const email = requiredEmail(input.email);
        const password = requiredText(input.password, "请输入密码。");
        legalAgreementProof(input.legalAgreement);
        const proof = registrationEmailVerificationProof(input.emailVerification);
        try {
          await cognitoConfirmSignUp(email, proof.code.trim());
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message.includes("CodeMismatchException")) {
            throw portalError("验证码不正确，请重新输入。");
          }
          if (message.includes("ExpiredCodeException")) {
            throw portalError("验证码已过期，请重新发送。");
          }
          if (!message.includes("NotAuthorizedException")) {
            throw portalError("邮箱验证失败，请稍后重试。");
          }
          // Already confirmed (interrupted earlier attempt): resume at
          // login + provision instead of stranding the account.
        }
        const token = await withPortalAuthLock(() => cognitoLogin(email, password));
        await cognitoProvisionRegistration(email, token);
        const session = await cognitoSessionFromToken(email, token);
        return {
          status: "registered" as const,
          userRef: session.userRef,
          session,
          commercialModel: "legacy" as const,
          trial: {
            durationDays: 0,
            validUntil: now().toISOString(),
            accessRequestStatus: "not_required"
          },
          safety: {
            noAdminApi: true as const,
            noPaymentActivation: true as const,
            noPublicAdmin: true as const,
            noRawCustomerDataReturned: true as const,
            rawPasswordReturned: false as const
          }
        };
      }
      const emailVerification = registrationEmailVerificationProof(input.emailVerification);
      const legalAgreement = legalAgreementProof(input.legalAgreement);
      const body = await withPortalAuthLock(() => jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/registration"), {
        method: "POST",
        body: JSON.stringify({
          email: requiredEmail(input.email),
          password: requiredText(input.password, "请输入密码。"),
          legalAgreement,
          emailVerification
        })
      }));
      readCookieSession(body.session);
      return mapRegistrationResult(body);
    },

    async authenticate(input) {
      if (input.mode === "email") {
        verifiedHuman(input.humanVerification);
        requiredEmail(input.email);
        requiredText(input.verificationCode, "请输入邮箱验证码。");
        throw portalError("邮箱验证码登录尚未启用。");
      }
      if (input.mode === "authenticator") {
        if (cognitoEnabled) cognitoUnavailable();
        return createSession(
          requiredText(input.accountId, "请输入电子邮箱。"),
          requiredText(input.totpCode, "请输入动态验证码。"),
          input.mode,
          verifiedHuman(input.humanVerification)
        );
      }
      if (input.mode === "password") {
        const accountId = requiredText(input.accountId, "请输入电子邮箱。");
        if (cognitoEnabled) {
          const password = requiredText(input.password, "请输入密码。");
          let token: { accessToken: string; expiresAtMs: number };
          try {
            token = await withPortalAuthLock(() => cognitoLogin(accountId, password));
          } catch (error) {
            if (error instanceof PortalCognitoChallengeError
                && error.challengeName === "SOFTWARE_TOKEN_MFA") {
              pendingMfaEmail = accountId;
              return {
                status: "second_factor_required" as const,
                challengeRef: "cognito-software-token-mfa",
                userRef: accountId,
                displayName: accountId,
                authMode: "password" as const,
                availableFactors: ["authenticator" as const],
                expiresInSeconds: 300,
                issuedAt: now().toISOString(),
                safety: {
                  noAdminApi: true as const,
                  noPublicAuthActivated: true as const,
                  noSessionCreated: true as const
                }
              };
            }
            throw error;
          }
          try {
            return await cognitoSessionFromToken(accountId, token);
          } catch {
            // Confirmed self-registered user whose provisioning did not
            // complete: provision once (idempotent) and retry. A second
            // failure surfaces; no silent half-provisioned session.
            await cognitoProvisionRegistration(accountId, token);
            return cognitoSessionFromToken(accountId, token);
          }
        }
        const body = await withPortalAuthLock(() => jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/password/session"), {
          method: "POST",
          body: JSON.stringify({
            accountId,
            password: requiredText(input.password, "请输入密码。"),
            rememberMe: input.rememberMe === true,
            humanVerification: backendHumanVerification(input.humanVerification)
          })
        }));
        if (body.challenge) {
          const factors = Array.isArray(body.challenge.availableFactors)
            ? body.challenge.availableFactors.map((factor: unknown) => portalFactor(String(factor))).filter(Boolean) as PortalSecondFactorKind[]
            : [];
          return {
            status: "second_factor_required",
            challengeRef: requiredText(body.challenge.challengeRef, "二次验证会话无效。"),
            userRef: requiredText(body.challenge.userRef ?? body.challenge.loginRef ?? accountId, "用户会话无效。"),
            displayName: String(body.challenge.displayName ?? body.challenge.userRef ?? body.challenge.loginRef ?? accountId),
            authMode: "password",
            availableFactors: factors,
            expiresInSeconds: Number(body.challenge.expiresInSeconds ?? 300),
            issuedAt: body.challenge.issuedAt ?? now().toISOString(),
            safety: {
              noAdminApi: true,
              noPublicAuthActivated: true,
              noSessionCreated: true
            }
          };
        }
        const session = body.session ?? {};
        return readCookieSession(session);
      }

      if (cognitoEnabled) cognitoUnavailable();
      const humanVerification = verifiedHuman(input.humanVerification);
      const enrollmentBody = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/entry/enroll"), {
        method: "POST",
        body: JSON.stringify({
          entryToken: requiredText(input.entryToken, "开通链接无效，请重新打开邮件中的链接。"),
          encryptedTotpSecret: requiredText(input.encryptedTotpSecret, "请重新完成身份验证器设置。"),
          humanVerification
        })
      });
      const accountId = requiredText(enrollmentBody.enrollment?.accountId, "账号开通结果无效，请重新开始。");
      return createSession(accountId, requiredText(input.totpCode, "请输入动态验证码。"), input.mode, humanVerification);
    },

    async completeSecondFactor(input) {
      if (cognitoEnabled) {
        if (input.factor !== "authenticator" || !pendingMfaEmail) {
          throw portalError("二次验证会话无效，请重新登录。");
        }
        const email = pendingMfaEmail;
        const token = await cognitoCompleteTotp(
          requiredText(input.totpCode, "请输入身份验证器验证码。"));
        pendingMfaEmail = null;
        return cognitoSessionFromToken(email, token);
      }
      const body = await withPortalAuthLock(() => jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/password/second-factor"), {
        method: "POST",
        body: JSON.stringify({
          challengeRef: requiredText(input.challengeRef, "二次验证会话无效。"),
          factor: backendFactor(input.factor),
          ...(input.factor === "authenticator"
            ? { code: requiredText(input.totpCode, "请输入身份验证器验证码。") }
            : { passkeyProof: requiredText(input.passkeyProof, "通行密钥验证失败。") })
        })
      }));
      const session = body.session ?? {};
      return readCookieSession(session);
    },

    async fetchCurrentState(input) {
      if (!input.userRef.trim()) {
        throw portalError("用户会话无效。");
      }
      if (cognitoEnabled) {
        // Access-requests (credential delivery) and security state are
        // deliberately not on the Worker read surface; entitlements are.
        // Usage rides the rollup aggregate endpoint: without it the
        // subscription page has no usage source in flag-on mode (the
        // legacy path carried usage on subscription requests, which are
        // empty here), so the meter would sit at zero forever.
        const [body, requestsBody, usageBody, mfaEnabled] = await Promise.all([
          cognitoReadJson("/api/read/v1/me/entitlements"),
          cognitoReadJson("/api/read/v1/me/subscription/requests"),
          cognitoReadJson("/api/read/v1/me/usage"),
          cognitoMfaEnabled(await cognitoAccessToken()),
        ]);
        const subscriptionRequests = (Array.isArray(requestsBody.items)
          ? requestsBody.items as Record<string, unknown>[] : [])
          .map((item) => mapAccessRequest(item as never));
        const usageByEntitlement = new Map<string, Record<string, unknown>>();
        for (const row of Array.isArray(usageBody.usage)
          ? usageBody.usage as Record<string, unknown>[] : []) {
          if (typeof row.entitlementId === "string") {
            usageByEntitlement.set(row.entitlementId, row);
          }
        }
        const rows = Array.isArray(body.entitlements)
          ? body.entitlements as Record<string, unknown>[] : [];
        const accountEntitlements = rows.map((record) => {
          const trafficLimitBytes = Number(record.trafficLimitBytes ?? 0);
          const validUntil = typeof record.validUntil === "string" ? record.validUntil : undefined;
          const usageRow = typeof record.id === "string"
            ? usageByEntitlement.get(record.id) : undefined;
          return mapAccountEntitlement({
            ...record,
            // trafficLimitBytes 0 means unlimited, not unusable.
            usable: record.status === "active" && !!validUntil
              && Date.parse(validUntil) > now().getTime(),
            quota: { trafficGb: trafficLimitBytes / (1024 ** 3) },
            ...(usageRow ? { usage: {
              uploadBytes: usageRow.uploadBytes,
              downloadBytes: usageRow.downloadBytes,
              usedBytes: usageRow.totalBytes,
              updatedAt: usageRow.lastObservedAt,
            } } : {}),
          });
        });
        return {
          userRef: input.userRef,
          subscriptionRequest:
            subscriptionRequests[subscriptionRequests.length - 1] ?? null,
          subscriptionRequests,
          accountEntitlements,
          historySummary: historySummaryForRequests(subscriptionRequests),
          security: {
            ...fallbackHttpSecurityState(),
            authenticatorBound: mfaEnabled,
          },
          updatedAt: now().toISOString(),
          safety: { noAdminApi: true, noPaymentActivation: true, noPublicAdmin: true },
        };
      }
      const query = new URLSearchParams({ portalUserRef: input.userRef });
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, `/api/portal/access-requests/current?${query.toString()}`), {
        method: "GET",
        ...(input.sessionRef ? { headers: portalSessionHeaders(input.sessionRef) } : {})
      });
      const items = Array.isArray(body.items)
        ? body.items as Parameters<typeof mapAccessRequest>[0][]
        : [];
      const subscriptionRequests = items.map((item) => mapAccessRequest(item));
      const accountEntitlements = Array.isArray(body.accountEntitlements)
        ? (body.accountEntitlements as Record<string, unknown>[]).map((item) => mapAccountEntitlement(item))
        : [];
      const latest = subscriptionRequests[subscriptionRequests.length - 1] ?? null;
      // LOAD-P1-04: the security read is advisory for hydration — the
      // entitlements and orders above are the page. A 503 / timeout / hang
      // here used to throw out of fetchCurrentState and drop the whole
      // portal to the "unavailable" screen (or stall it on "restoring"
      // forever). Degrade to fallback flags marked degraded instead; the
      // profile page renders that as temporarily unavailable.
      let security: PortalUserSecurityState;
      if (!input.sessionRef) {
        security = fallbackHttpSecurityState();
      } else {
        try {
          security = mapSecurityState((await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/security/current"), {
            method: "GET",
            headers: portalSessionHeaders(input.sessionRef)
          })).security);
        } catch {
          security = degradedHttpSecurityState();
        }
      }
      return {
        userRef: input.userRef,
        subscriptionRequest: latest,
        subscriptionRequests,
        accountEntitlements,
        historySummary: historySummaryForRequests(subscriptionRequests),
        security,
        updatedAt: latest?.updatedAt ?? now().toISOString(),
        safety: {
          noAdminApi: true,
          noPaymentActivation: true,
          noPublicAdmin: true
        }
      };
    },

    async fetchCurrentResource(input) {
      if (cognitoEnabled) cognitoUnavailable();
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/resources/current"), {
        method: "GET",
        headers: portalSessionHeaders(input.sessionRef)
      });
      return parsePortalCurrentResource(body);
    },

    async createCurrentResourceSetup(input) {
      if (cognitoEnabled) cognitoUnavailable();
      const idempotencyKey = requiredText(input.idempotencyKey, "配置请求无效。");
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/resources/current/setup"), {
        method: "POST",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({ idempotencyKey })
      });
      return parsePortalCurrentResourceSetupDelivery(body);
    },

    async acknowledgeCurrentResourceSetup(input) {
      if (cognitoEnabled) cognitoUnavailable();
      const handoffRef = requiredText(input.handoffRef, "配置确认无效。");
      await noContentRequest(fetchFn, endpoint(baseUrl, "/api/portal/resources/current/setup/ack"), {
        method: "POST",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({ handoffRef })
      }, "配置确认结果无效。");
    },

    async fetchSecurityState(input) {
      if (cognitoEnabled) {
        return {
          ...fallbackHttpSecurityState(),
          authenticatorBound: await cognitoMfaEnabled(await cognitoAccessToken()),
        };
      }
      const sessionRef = requiredText(input.sessionRef, "用户会话无效。");
      // LOAD-P1-04: same degradation as fetchCurrentState — the walletFirst
      // hydration awaits this inside Promise.all, so a failure here used
      // to fail the whole hydration. Return degraded fallback flags
      // instead; the caller keeps the page and the profile panel shows the
      // security state as temporarily unavailable.
      try {
        const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/security/current"), {
          method: "GET",
          headers: portalSessionHeaders(sessionRef)
        });
        return mapSecurityState(body.security);
      } catch {
        return degradedHttpSecurityState();
      }
    },

    async requestPasswordReset(input) {
      if (!cognitoEnabled) throw portalError("忘记密码在当前登录方式下暂不可用。");
      const email = requiredEmail(input.email);
      try {
        await cognitoForgotPassword(email);
      } catch (error) {
        // Do not reveal whether the account exists or is verified:
        // both get the same outward "code sent" result.
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes("UserNotFoundException")
          || message.includes("UserNotConfirmedException")) return;
        throw passwordFlowError(error, "验证码发送失败，请稍后重试。");
      }
    },

    async confirmPasswordReset(input) {
      if (!cognitoEnabled) throw portalError("忘记密码在当前登录方式下暂不可用。");
      const email = requiredEmail(input.email);
      const code = requiredText(input.code, "请输入邮箱验证码。");
      const newPassword = requiredText(input.newPassword, "请输入新密码。");
      try {
        await cognitoConfirmForgotPassword(email, code, newPassword);
      } catch (error) {
        throw passwordFlowError(error, "密码重置失败，请稍后重试。");
      }
      // Any stored refresh token predates the reset; force a fresh login.
      cognitoToken = null;
      cognitoEmail = null;
      cognitoClear();
    },

    async changePassword(input) {
      if (!cognitoEnabled) throw portalError("修改密码在当前登录方式下暂不可用。");
      const currentPassword = requiredText(input.currentPassword, "请输入当前密码。");
      const newPassword = requiredText(input.newPassword, "请输入新密码。");
      try {
        await cognitoChangePassword(await cognitoAccessToken(), currentPassword, newPassword);
      } catch (error) {
        if (error instanceof Error && error.message.includes("登录状态已失效")) throw error;
        throw passwordFlowError(error, "修改密码失败，请稍后重试。", "changePassword");
      }
    },

    async fetchPaymentOrders(input) {
      if (cognitoEnabled) cognitoUnavailable();
      requiredText(input.userRef, "用户会话无效。");
      const query = new URLSearchParams();
      if (input.status) query.set("status", input.status);
      if (input.plan) query.set("plan", input.plan);
      const suffix = query.toString() ? `?${query.toString()}` : "";
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, `/api/portal/payments/current${suffix}`), {
        method: "GET",
        headers: portalSessionHeaders(input.sessionRef)
      });
      const orders = Array.isArray(body.payments?.orders)
        ? body.payments.orders as Record<string, unknown>[]
        : [];
      return orders.map((order) => mapPaymentOrder(order));
    },

    async createPaymentCheckout(input) {
      if (cognitoEnabled) cognitoUnavailable();
      requiredText(input.userRef, "用户会话无效。");
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/payments/checkout"), {
        method: "POST",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({
          plan: normalizePaymentPlan(input.planId),
          clientTarget: input.clientTarget,
          channel: input.channel,
          device: input.device
        })
      });
      const checkout = body.checkout ?? {};
      return {
        provider: String(checkout.provider ?? "niuniu-pay"),
        order: mapPaymentOrder(checkout.order ?? {}),
        safety: {
          noRawMerchantKey: true,
          noRawProviderPayload: true,
          noSubscriptionIssued: true
        }
      };
    },

    async startAuthenticatorEnrollment(input) {
      if (cognitoEnabled) {
        const userRef = requiredText(input.userRef, "用户会话无效。");
        const secret = await cognitoAssociateTotp(await cognitoAccessToken());
        const accountLabel = cognitoEmail ?? cognitoStoredEmail() ?? userRef;
        const otpauthUri = `otpauth://totp/${encodeURIComponent(`FLINK VPN:${accountLabel}`)}`
          + `?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent("FLINK VPN")}`;
        return {
          status: "preview" as const,
          enrollmentRef: "cognito-software-token",
          userRef,
          issuer: "FLINK VPN",
          accountLabel,
          manualKey: secret,
          otpauthUri,
          qrDataUri: await createQrDataUri(otpauthUri),
          expiresInSeconds: 300,
          issuedAt: now().toISOString(),
          safety: {
            noAdminApi: true as const,
            noPublicAuthActivated: true as const,
            noProductionCredentialMutation: true as const
          }
        };
      }
      const userRef = requiredText(input.userRef, "用户会话无效。");
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/security/totp/enrollment"), {
        method: "POST",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({})
      });
      const enrollment = body.enrollment ?? {};
      const otpauthUri = requiredText(enrollment.otpauthUri, "身份验证器绑定结果无效。");
      return {
        status: "preview",
        enrollmentRef: requiredText(enrollment.enrollmentRef, "身份验证器绑定会话无效。"),
        userRef,
        issuer: requiredText(enrollment.issuer, "身份验证器绑定结果无效。"),
        accountLabel: String(enrollment.accountLabel ?? userRef),
        manualKey: requiredText(enrollment.manualKey, "身份验证器绑定结果无效。"),
        otpauthUri,
        qrDataUri: await createQrDataUri(otpauthUri),
        expiresInSeconds: Number(enrollment.expiresInSeconds ?? 300),
        issuedAt: enrollment.issuedAt ?? now().toISOString(),
        safety: {
          noAdminApi: true,
          noPublicAuthActivated: true,
          noProductionCredentialMutation: true
        }
      };
    },

    async confirmAuthenticatorEnrollment(input) {
      if (cognitoEnabled) {
        const userRef = requiredText(input.userRef, "用户会话无效。");
        await cognitoVerifyTotp(
          await cognitoAccessToken(),
          requiredText(input.totpCode, "请输入 6 位动态码。"));
        return {
          status: "bound_preview" as const,
          userRef,
          method: "totp" as const,
          boundAt: now().toISOString(),
          safety: {
            noAdminApi: true as const,
            noPublicAuthActivated: true as const,
            noProductionCredentialMutation: true as const,
            noRawSecretReturned: true as const
          }
        };
      }
      const userRef = requiredText(input.userRef, "用户会话无效。");
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/security/totp/enrollment/confirm"), {
        method: "POST",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({
          enrollmentRef: requiredText(input.enrollmentRef, "身份验证器绑定会话无效。"),
          code: requiredText(input.totpCode, "请输入 6 位动态码。")
        })
      });
      const binding = body.binding ?? {};
      return {
        status: "bound_preview",
        userRef,
        method: "totp",
        boundAt: binding.boundAt ?? now().toISOString(),
        safety: {
          noAdminApi: true,
          noPublicAuthActivated: true,
          noProductionCredentialMutation: true,
          noRawSecretReturned: true
        }
      };
    },

    async enablePasskey(input) {
      requiredText(input.userRef, "用户会话无效。");
      throw portalError("通行密钥绑定尚未启用。");
    },

    async exportPasskey(input) {
      requiredText(input.userRef, "用户会话无效。");
      throw portalError("通行密钥导出尚未启用。");
    },

    async applyForSubscription(input) {
      if (cognitoEnabled) {
        return cognitoSubscriptionWrite(
          "/api/write/v1/me/subscription/generate",
          `subscription-${crypto.randomUUID()}`,
          { planId: input.planId, clientTarget: input.clientTarget });
      }
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/access-requests"), {
        method: "POST",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({
          portalUserRef: requiredText(input.userRef, "用户会话无效。"),
          plan: input.planId,
          clientTarget: input.clientTarget,
          durationDays: input.durationDays,
          quantity: input.quantity
        })
      });
      return mapAccessRequest(body.request ?? {});
    },

    async submitSupportRequest(input) {
      // Legacy submit path only. In Cognito mode the support panel
      // uses the support sub-client (BFF read/write surface -> relay
      // user surface -> Worker); this method stays for the legacy
      // cookie session and must not be called in flag-on mode.
      if (cognitoEnabled) throw portalError("请通过 support@gccwebos.com 联系支持。");
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/support-requests"), {
        method: "POST",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({
          portalUserRef: requiredText(input.userRef, "用户会话无效。"),
          category: input.category,
          message: normalizeSupportMessage(input.message),
          clientTarget: input.clientTarget,
          subscriptionRequestRef: input.subscriptionRequestRef
        })
      });
      return mapSupportRequest(body.request ?? {});
    },

    async revealSubscription(input) {
      if (cognitoEnabled) {
        return cognitoSubscriptionWrite(
          "/api/write/v1/me/subscription/reveal",
          `subscription-${crypto.randomUUID()}`,
          { requestRef: requiredText(input.requestRef, "申请记录无效。") });
      }
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/access-requests/reveal"), {
        method: "POST",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({
          portalUserRef: requiredText(input.userRef, "用户会话无效。"),
          requestRef: requiredText(input.requestRef, "申请记录无效。")
        })
      });
      return mapAccessRequest(body.request ?? {});
    },

    async refreshSubscription(input) {
      // No BFF refresh surface; reset is the supported rotation path.
      if (cognitoEnabled) throw portalError("请使用重置订阅链接。");
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/access-requests/refresh"), {
        method: "POST",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({
          portalUserRef: requiredText(input.userRef, "用户会话无效。"),
          requestRef: requiredText(input.requestRef, "申请记录无效。"),
          clientTarget: input.clientTarget
        })
      });
      return mapAccessRequest(body.request ?? {});
    },

    async resetSubscriptionLink(input) {
      if (cognitoEnabled) {
        return cognitoSubscriptionWrite(
          "/api/write/v1/me/subscription/reset",
          requiredText(input.idempotencyKey, "重置请求无效。"),
          { requestRef: requiredText(input.requestRef, "申请记录无效。") });
      }
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/access-requests/reset-link"), {
        method: "POST",
        cache: "no-store",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({
          requestRef: requiredText(input.requestRef, "申请记录无效。"),
          idempotencyKey: requiredText(input.idempotencyKey, "重置请求无效。"),
          confirmed: true
        })
      });
      return mapAccessRequest(body.request ?? {});
    },

    async disableSubscription(input) {
      // No BFF disable surface (P-4 downgrade): entry removed in UI.
      if (cognitoEnabled) throw portalError("停用订阅链接暂不可用，请使用重置。");
      const body = await jsonRequest(fetchFn, endpoint(baseUrl, "/api/portal/access-requests/disable"), {
        method: "POST",
        headers: portalSessionHeaders(input.sessionRef),
        body: JSON.stringify({
          portalUserRef: requiredText(input.userRef, "用户会话无效。"),
          requestRef: requiredText(input.requestRef, "申请记录无效。")
        })
      });
      return mapAccessRequest(body.request ?? {});
    }
  };
}
