// Unified home loading state + per-account snapshot cache (2026-12-12).
//
// One phase drives the whole dashboard: INITIALIZING (no identity yet) ->
// LOADING (core data in flight, unified skeleton) -> READY (every core
// value presented in a single swap) or ERROR (core failure, unified retry).
// A cached snapshot counts as READY immediately; the fresh core result then
// replaces it in one swap, never field by field.
//
// Security: the subscription link is NEVER persisted. Reveal stays an
// explicit user action (see dashboard-subscription-card), so the snapshot
// only records whether a subscription is available, never the URL or QR.

export type HomePhase = "INITIALIZING" | "LOADING" | "READY" | "ERROR";

export type HomeSnapshot = {
  version: 1;
  savedAt: number;
  planLabel: string | null;
  hasPlan: boolean;
  resourceState: "active" | "pending" | "empty";
  reconciliation: boolean;
  expiryText: string;
  remainingDays: number | null;
  trafficLabel: string;
  trafficUsedBytes: number | null;
  trafficTotalBytes: number;
  trafficUsedPercent: number | null;
  hasTrafficAccess: boolean;
  walletBalance: number | null;
  subscriptionAvailable: boolean;
};

const CACHE_PREFIX = "flylink-home-snapshot-v1:";
const CACHE_MAX_AGE_MS = 7 * 24 * 3600_000;

/** cyrb53 double-seed hash: the storage key never contains the raw user id. */
export function homeIdentityHash(userRef: string): string {
  const hash = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < userRef.length; i++) {
      const ch = userRef.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  };
  return hash(0) + hash(0x9e3779b9);
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isSnapshot(value: unknown): value is HomeSnapshot {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  return s.version === 1
    && typeof s.savedAt === "number"
    && (typeof s.planLabel === "string" || s.planLabel === null)
    && typeof s.hasPlan === "boolean"
    && (s.resourceState === "active" || s.resourceState === "pending" || s.resourceState === "empty")
    && typeof s.expiryText === "string"
    && typeof s.trafficLabel === "string"
    && typeof s.trafficTotalBytes === "number"
    && (typeof s.walletBalance === "number" || s.walletBalance === null)
    && typeof s.subscriptionAvailable === "boolean"
    // Defence in depth: a snapshot carrying a link is never trusted.
    && !("subscriptionUrl" in s) && !("url" in s) && !("qrImage" in s);
}

export function readHomeSnapshot(userRef: string | null, now = Date.now()): HomeSnapshot | null {
  if (!userRef) return null;
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(CACHE_PREFIX + homeIdentityHash(userRef));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isSnapshot(parsed) || now - parsed.savedAt > CACHE_MAX_AGE_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeHomeSnapshot(userRef: string | null, snapshot: HomeSnapshot): void {
  if (!userRef) return;
  const store = storage();
  if (!store) return;
  try {
    store.setItem(CACHE_PREFIX + homeIdentityHash(userRef), JSON.stringify(snapshot));
  } catch {
    // Cache is an optimisation only; quota/privacy-mode failures are silent.
  }
}

/** Logout / session invalidation: drop every account's home snapshot. */
export function clearHomeSnapshots(): void {
  const store = storage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key && key.startsWith(CACHE_PREFIX)) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    // Best effort; the in-memory view is already cleared by the caller.
  }
}

export type HomeCoreState = {
  hasIdentity: boolean;
  /** Wallet is the last core read to settle; plan/traffic/subscription
   *  availability arrive with session hydration before the shell mounts. */
  walletPhase: "loading" | "ready" | "empty" | "unavailable" | "error";
  walletRetryable: boolean;
  hasCache: boolean;
  timedOut: boolean;
};

export function deriveHomePhase(core: HomeCoreState): HomePhase {
  if (!core.hasIdentity) return "INITIALIZING";
  if (core.walletPhase === "ready" || core.walletPhase === "empty") return "READY";
  // No wallet client configured: fixed placeholder, never blocks the home.
  if (core.walletPhase === "unavailable" && !core.walletRetryable) return "READY";
  if (core.hasCache) return "READY";
  if (core.walletPhase === "error" || core.walletPhase === "unavailable") return "ERROR";
  if (core.timedOut) return "ERROR";
  return "LOADING";
}
