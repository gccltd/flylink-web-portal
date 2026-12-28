import type { PortalSession } from "./user-portal-types";

export const PORTAL_BROWSER_CONTEXT = /^portalctx_[0-9a-f]{64}$/u;
const CHANNEL = "gccwebos-portal-session-changed-v1";
const LOGOUT_PENDING = "gccwebos-portal-logout-pending-v1";

export function readPendingPortalLogout(): string | null {
  try { const value = window.sessionStorage.getItem(LOGOUT_PENDING); return value && PORTAL_BROWSER_CONTEXT.test(value) ? value : null; } catch { return null; }
}
export function stagePendingPortalLogout(context: string) {
  if (!PORTAL_BROWSER_CONTEXT.test(context)) throw new Error("Portal session context is invalid.");
  try { window.sessionStorage.setItem(LOGOUT_PENDING, context); } catch { /* server revocation still required */ }
}
export function clearPendingPortalLogout() {
  try { window.sessionStorage.removeItem(LOGOUT_PENDING); } catch { /* optional storage */ }
}

// This public context is not a credential. The server must match it against
// the HttpOnly cookie for every authenticated operation, including logout.
export function createPortalBrowserFetch(rawFetch: typeof fetch): typeof fetch {
  return async (input, init = {}) => {
    if (typeof input !== "string" && !(input instanceof URL)) {
      throw new Error("Portal request target is invalid.");
    }
    const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost";
    const url = new URL(String(input), origin);
    if (url.origin !== origin || !url.pathname.startsWith("/api/portal/") || url.username || url.password || url.hash) {
      throw new Error("Portal request target is invalid.");
    }
    const headers = new Headers(init.headers);
    const reference = headers.get("X-Portal-Session");
    const explicitContext = headers.get("X-Portal-Session-Context");
    const cookie = reference === null || PORTAL_BROWSER_CONTEXT.test(reference);
    if (explicitContext && (!PORTAL_BROWSER_CONTEXT.test(explicitContext) || (reference && reference !== explicitContext))) {
      throw new Error("Portal session context is invalid.");
    }
    if (cookie) {
      headers.delete("X-Portal-Session");
      if (reference) headers.set("X-Portal-Session-Context", reference);
      headers.set("X-Portal-Request", "browser-v1");
    } else {
      headers.delete("X-Portal-Request");
    }
    return rawFetch(input, { ...init, headers, credentials: cookie ? "same-origin" : "omit", cache: "no-store", redirect: "error" });
  };
}

export function readCookieSession(raw: unknown): PortalSession {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Portal session is invalid.");
  const session = raw as Record<string, unknown>;
  const fields = new Set(["sessionRef", "transport", "expiresAt", "issuedAt", "userRef", "loginRef", "displayName", "authMethod", "status"]);
  if (Object.keys(session).some((key) => !fields.has(key)) || (session.status !== undefined && session.status !== "active")
    || !["password", "totp", "passkey"].includes(String(session.authMethod))) throw new Error("Portal session is invalid.");
  if (session.transport !== "cookie" || typeof session.sessionRef !== "string" || !PORTAL_BROWSER_CONTEXT.test(session.sessionRef)
    || typeof session.expiresAt !== "string" || !Number.isFinite(Date.parse(session.expiresAt))
    || typeof session.issuedAt !== "string" || !Number.isFinite(Date.parse(session.issuedAt))
    || typeof (session.userRef ?? session.loginRef) !== "string") throw new Error("Portal session is invalid.");
  const userRef = String(session.userRef ?? session.loginRef);
  if (!userRef.trim()) throw new Error("Portal session is invalid.");
  return {
    status: "authenticated_preview", sessionRef: session.sessionRef, transport: "cookie", expiresAt: session.expiresAt,
    userRef, displayName: typeof session.displayName === "string" ? session.displayName : userRef,
    authMode: session.authMethod === "totp" ? "authenticator" : session.authMethod === "passkey" ? "passkey" : "password",
    registeredAt: session.issuedAt,
    safety: { noAdminApi: true, noPublicAuthActivated: true, noRawPasswordReturned: true },
  };
}

// A lock is a coordination aid on supporting browsers, not the server's
// authorization boundary. The public context remains mandatory either way.
export async function withPortalAuthLock<T>(operation: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("Portal auth lock timed out.")), 30_000);
    try {
      return await navigator.locks.request("gccwebos-portal-auth-write-v1", { signal: controller.signal }, async () => {
        clearTimeout(timer);
        return operation();
      });
    } finally { clearTimeout(timer); }
  }
  return operation();
}

type SessionChannel = { channel: BroadcastChannel; listeners: Set<() => void> };
let pageSessionChannel: SessionChannel | null = null;

function getPageSessionChannel(): SessionChannel | null {
  if (typeof window === "undefined" || typeof window.BroadcastChannel === "undefined") return null;
  if (pageSessionChannel) return pageSessionChannel;
  try {
    const channel = new window.BroadcastChannel(CHANNEL);
    const shared = { channel, listeners: new Set<() => void>() };
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data && typeof event.data === "object" && Object.keys(event.data).length === 1
        && (event.data as { type?: unknown }).type === "session-changed") {
        for (const invalidate of shared.listeners) invalidate();
      }
    };
    pageSessionChannel = shared;
    return shared;
  } catch { return null; }
}

function closeUnusedPageSessionChannel(shared: SessionChannel) {
  if (shared.listeners.size) return;
  shared.channel.close();
  if (pageSessionChannel === shared) pageSessionChannel = null;
}

export function broadcastPortalSessionChange() {
  const shared = getPageSessionChannel();
  if (!shared) return;
  // BroadcastChannel excludes only the sending object, not the whole tab.
  // Reuse this page's subscriber object so login cannot invalidate itself.
  try { shared.channel.postMessage({ type: "session-changed" }); } catch { /* optional coordination */ }
  finally { closeUnusedPageSessionChannel(shared); }
}

export function subscribePortalSessionChange(invalidate: () => void) {
  const shared = getPageSessionChannel();
  if (!shared) return () => {};
  const listener = () => invalidate();
  shared.listeners.add(listener);
  return () => {
    shared.listeners.delete(listener);
    closeUnusedPageSessionChannel(shared);
  };
}

// "notifications" is a deep-link-only view (#portal=notifications,
// e.g. from the desktop app): it opens the bell drawer over the
// dashboard instead of rendering a standalone page.
const VIEWS = ["start", "setup", "dashboard", "usage", "marketplace", "orders", "wallet", "redeem", "referrals", "profile", "settings", "support", "notifications"] as const;
const ORDER_FILTERS = ["all", "coins_consumption", "coin_recharge", "plans_services"] as const;
// Gift card codes are 32 chars of the Worker's code alphabet. The hash
// `code` parameter is whitelisted for the redeem view only, and only in
// this exact shape; anything else is dropped, never prefilled.
const GIFTCARD_CODE = /^[A-Za-z0-9_-]{32}$/u;
export type PortalLocation = {
  view: typeof VIEWS[number];
  orderFilter: typeof ORDER_FILTERS[number];
  redeemCode?: string;
};
const DEFAULT_LOCATION: PortalLocation = { view: "start", orderFilter: "all" };
export function readPortalLocation(): PortalLocation {
  return parsePortalHash(typeof window === "undefined" ? "" : window.location.hash);
}
export function parsePortalHash(hash: string): PortalLocation {
  const query = new URLSearchParams(hash.slice(1));
  // The merged account & security page has no subviews. A legacy
  // `profile=profile|security` hash is still accepted so old links land
  // on the profile view; its value is ignored. `code` is the gift card
  // prefill for `#portal=redeem&code=…` links; it is captured into
  // navigation state and stripped from the URL by writePortalLocation
  // once a session exists, so the code does not linger in the address
  // bar or history.
  if ([...query.keys()].some((key) => !["portal", "orders", "profile", "code", "opened"].includes(key))) return { ...DEFAULT_LOCATION };
  const view = query.get("portal");
  const filter = query.get("orders") ?? "all";
  const profile = query.get("profile") ?? "profile";
  const code = query.get("code");
  if (!VIEWS.includes(view as PortalLocation["view"]) || !ORDER_FILTERS.includes(filter as PortalLocation["orderFilter"])
    || !["profile", "security"].includes(profile)
    || ((code !== null || query.has("opened")) && view !== "redeem")) return { ...DEFAULT_LOCATION };
  const location: PortalLocation = {
    view: view as PortalLocation["view"],
    orderFilter: filter as PortalLocation["orderFilter"],
  };
  if (code !== null && GIFTCARD_CODE.test(code)) {
    location.redeemCode = code;
    // Legacy `opened=1` (pre-login unbox hint) is accepted and ignored:
    // there is no opening stage to skip any more.
  }
  return location;
}
export function giftcardReturnHash(code: string | null): string {
  if (!code || !GIFTCARD_CODE.test(code)) return "#portal=redeem";
  return `#portal=redeem&code=${code}`;
}
// Return-to hash for the register/login round-trip: a visitor who
// arrived on a gift card link keeps the redeem view and prefilled code
// through registration, then writePortalLocation strips the code once
// a session exists. Empty for every other location.
export function redeemReturnHash(): string {
  const location = readPortalLocation();
  if (location.view !== "redeem") return "";
  // The redeem intent itself survives registration even before a code
  // is typed; the code rides along when one was captured.
  return giftcardReturnHash(location.redeemCode ?? null);
}
export function hasExplicitPortalView(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.hash.slice(1)).has("portal");
}
export function writePortalLocation(location: PortalLocation) {
  if (typeof window === "undefined") return;
  // Deliberately never writes redeemCode back: the gift card code lives
  // only in navigation state after capture (see readPortalLocation).
  const hash = new URLSearchParams({ portal: location.view });
  if (location.view === "orders") hash.set("orders", location.orderFilter);
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${hash}`);
}
