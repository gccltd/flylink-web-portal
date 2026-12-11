// Load-state audit, Phase 2 track A.
//
// Referral client (src/features/user-portal/referrals/referral-client.ts):
// 15 s AbortController deadline (REQUEST_TIMEOUT_MS), structured error
// contract with per-code retryability, exact-shape projections. The panel
// (portal-referral-panel.tsx) adds its own load()/retry/30 s refresh on
// top; panel behaviour is tested in load-referral-panel.test.tsx.
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  createPortalReferralClient,
  PortalReferralClientError
} from "../../src/features/user-portal/referrals/referral-client";

const SESSION = "portalsession_fixture";
const POLICY = {
  policyRef: "policy_fixture",
  version: 1,
  effectiveAt: "2026-09-08T00:00:00.000Z",
  rateBps: 500,
  rounding: "floor",
  attributionDays: 30,
  confirmationDays: 7
};
const PROFILE = { eligible: true, linkPath: `/r/${"A".repeat(32)}`, policy: POLICY };
const PERFORMANCE = {
  registrations: 4,
  firstRechargeConversions: 1,
  creditedFirstRechargeCoins: 100,
  pendingRewardCoins: 5,
  availableRewardCoins: 0,
  reversedRewardCoins: 0,
  conversionRate: 0.25,
  reconciliationRequired: false
};

function response(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected: false,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body))
  } as Response;
}

function hangingFetch() {
  return vi.fn<typeof fetch>(async (_url, init) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("The operation was aborted.", "AbortError"));
      });
    });
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("referral client load states", () => {
  test("success: profile resolves with the policy attribution window", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ profile: PROFILE }))
    });
    await expect(client.getProfile({ sessionRef: SESSION })).resolves.toEqual({
      ...PROFILE,
      attributionDays: 30
    });
  });

  test("success: performance resolves with the computed conversion rate", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ performance: PERFORMANCE }))
    });
    await expect(client.getPerformance({ sessionRef: SESSION })).resolves.toEqual(PERFORMANCE);
  });

  test("empty: ineligible account is a valid state (no link, no policy), not an error", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ profile: { eligible: false, linkPath: null, policy: null } }))
    });
    await expect(client.getProfile({ sessionRef: SESSION })).resolves.toEqual({
      eligible: false,
      linkPath: null,
      policy: null,
      attributionDays: null
    });
  });

  test("empty: zero-activity performance resolves with conversion rate 0", async () => {
    const zero = {
      registrations: 0,
      firstRechargeConversions: 0,
      creditedFirstRechargeCoins: 0,
      pendingRewardCoins: 0,
      availableRewardCoins: 0,
      reversedRewardCoins: 0,
      conversionRate: 0,
      reconciliationRequired: false
    };
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ performance: zero }))
    });
    await expect(client.getPerformance({ sessionRef: SESSION })).resolves.toEqual(zero);
  });

  test("malformed: policy rate outside 1..10000 bps is rejected", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ profile: { ...PROFILE, policy: { ...POLICY, rateBps: 0 } } }))
    });
    await expect(client.getProfile({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "referral_request_failed", retryable: true });
  });

  test("malformed: link path of the wrong shape is rejected", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ profile: { ...PROFILE, linkPath: "/r/short" } }))
    });
    await expect(client.getProfile({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "referral_request_failed" });
  });

  test("malformed: attribution window disagreeing with the policy is rejected", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({
        profile: { ...PROFILE, policy: { ...POLICY, attributionDays: 30 }, attributionDays: 31 }
      }))
    });
    await expect(client.getProfile({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "referral_request_failed" });
  });

  test("malformed: performance whose conversionRate does not match registrations is rejected", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ performance: { ...PERFORMANCE, conversionRate: 0.5 } }))
    });
    await expect(client.getPerformance({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "referral_request_failed" });
  });

  test("error: 503 referral_unavailable is retryable", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ error: "referral_unavailable" }, 503))
    });
    await expect(client.getProfile({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "referral_unavailable", retryable: true });
  });

  test("error: 429 referral_rate_limited is retryable", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ error: "referral_rate_limited" }, 429))
    });
    await expect(client.getPerformance({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "referral_rate_limited", retryable: true });
  });

  test("error: 503 referral_policy_unavailable is NOT retryable", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ error: "referral_policy_unavailable" }, 503))
    });
    await expect(client.getProfile({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "referral_policy_unavailable", retryable: false });
  });

  test("error: empty 404 body maps to not_found, NOT retryable", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response("", 404))
    });
    await expect(client.getProfile({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "not_found", retryable: false });
  });

  test("error: 401 invalid_session is NOT retryable", async () => {
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ error: "invalid_session" }, 401))
    });
    await expect(client.getProfile({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "invalid_session", retryable: false });
  });

  test("timeout: a hung profile read aborts at 15 s and rejects retryable", async () => {
    vi.useFakeTimers();
    const fetchFn = hangingFetch();
    const client = createPortalReferralClient({ fetchFn });
    const pending = client.getProfile({ sessionRef: SESSION });
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(14_999);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).rejects.toMatchObject({
      code: "referral_request_failed",
      retryable: true
    });
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal?.aborted).toBe(true);
  });

  test("abort: an already-aborted caller signal rejects immediately as aborted, not failed", async () => {
    const controller = new AbortController();
    controller.abort();
    const client = createPortalReferralClient({
      fetchFn: vi.fn(async () => response({ profile: PROFILE }))
    });
    await expect(client.getProfile({ sessionRef: SESSION, signal: controller.signal }))
      .rejects.toMatchObject({ code: "referral_request_aborted", retryable: false });
  });

  test("abort: caller abort mid-flight surfaces as aborted, not as a generic failure", async () => {
    const caller = new AbortController();
    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    });
    const client = createPortalReferralClient({ fetchFn });
    const pending = client.getProfile({ sessionRef: SESSION, signal: caller.signal });
    caller.abort();
    await expect(pending).rejects.toMatchObject({ code: "referral_request_aborted" });
  });

  test("duplicate requests: the client has NO in-flight merge — two concurrent reads fetch twice", async () => {
    // Honest behaviour pin: de-duplication lives in the referral panel
    // (reads.current guard), not here.
    const fetchFn = vi.fn(async () => response({ profile: PROFILE }));
    const client = createPortalReferralClient({ fetchFn });
    await Promise.all([
      client.getProfile({ sessionRef: SESSION }),
      client.getProfile({ sessionRef: SESSION })
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
