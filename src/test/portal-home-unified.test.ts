import { beforeEach, describe, expect, test } from "vitest";
import {
  clearHomeSnapshots,
  deriveHomePhase,
  homeIdentityHash,
  readHomeSnapshot,
  writeHomeSnapshot,
  type HomeSnapshot
} from "../features/user-portal/dashboard/home-unified";

const snapshot = (overrides: Partial<HomeSnapshot> = {}): HomeSnapshot => ({
  version: 1,
  savedAt: Date.now(),
  planLabel: "100 GB 年度套餐",
  hasPlan: true,
  resourceState: "active",
  reconciliation: false,
  expiryText: "2027-01-01 到期",
  remainingDays: 300,
  trafficLabel: "10 GB / 100 GB",
  trafficUsedBytes: 10 * 1024 ** 3,
  trafficTotalBytes: 100 * 1024 ** 3,
  trafficUsedPercent: 10,
  hasTrafficAccess: true,
  walletBalance: 330,
  subscriptionAvailable: true,
  ...overrides
});

beforeEach(() => window.localStorage.clear());

describe("unified home phase", () => {
  const base = { hasIdentity: true, walletPhase: "loading" as const, walletRetryable: true, hasCache: false, timedOut: false };
  test("INITIALIZING without identity, LOADING while core in flight", () => {
    expect(deriveHomePhase({ ...base, hasIdentity: false })).toBe("INITIALIZING");
    expect(deriveHomePhase(base)).toBe("LOADING");
  });
  test("READY only when wallet settles or a cache snapshot exists", () => {
    expect(deriveHomePhase({ ...base, walletPhase: "ready" })).toBe("READY");
    expect(deriveHomePhase({ ...base, walletPhase: "empty" })).toBe("READY");
    expect(deriveHomePhase({ ...base, hasCache: true })).toBe("READY");
    expect(deriveHomePhase({ ...base, walletPhase: "error", hasCache: true })).toBe("READY");
  });
  test("ERROR on core failure or timeout without cache; no wallet client never blocks", () => {
    expect(deriveHomePhase({ ...base, walletPhase: "error" })).toBe("ERROR");
    expect(deriveHomePhase({ ...base, timedOut: true })).toBe("ERROR");
    expect(deriveHomePhase({ ...base, walletPhase: "unavailable", walletRetryable: false })).toBe("READY");
    expect(deriveHomePhase({ ...base, walletPhase: "unavailable", walletRetryable: true })).toBe("ERROR");
  });
});

describe("home snapshot cache", () => {
  test("round-trips per account and never leaks across accounts", () => {
    writeHomeSnapshot("user-a", snapshot({ walletBalance: 111 }));
    writeHomeSnapshot("user-b", snapshot({ walletBalance: 222 }));
    expect(readHomeSnapshot("user-a")?.walletBalance).toBe(111);
    expect(readHomeSnapshot("user-b")?.walletBalance).toBe(222);
    expect(readHomeSnapshot("user-c")).toBeNull();
    expect(readHomeSnapshot(null)).toBeNull();
  });
  test("key contains a hash, never the raw user id, and no subscription link is stored", () => {
    writeHomeSnapshot("user-secret-id", snapshot());
    const keys = Object.keys(window.localStorage);
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain("user-secret-id");
    expect(keys[0]).toContain(homeIdentityHash("user-secret-id"));
    const raw = window.localStorage.getItem(keys[0]) ?? "";
    expect(raw).not.toMatch(/https?:\/\//);
    expect(raw).not.toContain("subscriptionUrl");
  });
  test("rejects expired, corrupt and link-carrying snapshots", () => {
    writeHomeSnapshot("user-a", snapshot({ savedAt: Date.now() - 8 * 24 * 3600_000 }));
    expect(readHomeSnapshot("user-a")).toBeNull();
    window.localStorage.setItem(
      "flylink-home-snapshot-v1:" + homeIdentityHash("user-a"),
      JSON.stringify({ ...snapshot(), subscriptionUrl: "https://sub.example.test/x" })
    );
    expect(readHomeSnapshot("user-a")).toBeNull();
    window.localStorage.setItem(
      "flylink-home-snapshot-v1:" + homeIdentityHash("user-a"), "{broken"
    );
    expect(readHomeSnapshot("user-a")).toBeNull();
  });
  test("logout clearing removes every account snapshot but keeps other keys", () => {
    writeHomeSnapshot("user-a", snapshot());
    writeHomeSnapshot("user-b", snapshot());
    window.localStorage.setItem("unrelated", "keep");
    clearHomeSnapshots();
    expect(readHomeSnapshot("user-a")).toBeNull();
    expect(readHomeSnapshot("user-b")).toBeNull();
    expect(window.localStorage.getItem("unrelated")).toBe("keep");
  });
});
