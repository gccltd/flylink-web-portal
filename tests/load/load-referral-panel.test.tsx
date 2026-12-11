// Load-state audit, Phase 2 track A.
//
// Referral panel (src/features/user-portal/referrals/portal-referral-panel.tsx):
// the referrals view (#portal=referrals). Phases loading / ready /
// unavailable / error, retry button only when retryable, in-flight guard
// (reads.current) + 5 s focus-refresh throttle, 30 s auto-refresh.
// The referral *client* is mocked here except for the final test, which
// drives the panel with the REAL client over a hanging fetch to prove the
// 15 s client timeout surfaces as a panel error state.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { ReferralRewardsPanel } from "../../src/features/user-portal/referrals/portal-referral-panel";
import {
  createPortalReferralClient,
  PortalReferralClientError,
  type PortalReferralClient
} from "../../src/features/user-portal/referrals/referral-client";

const SESSION = "session_alpha";
const LINK_PATH = `/r/${"A".repeat(32)}`;
const POLICY = {
  policyRef: "policy_fixture",
  version: 1,
  effectiveAt: "2026-09-08T00:00:00.000Z",
  rateBps: 500,
  rounding: "floor" as const,
  attributionDays: 30,
  confirmationDays: 7
};
const PROFILE = { eligible: true, linkPath: LINK_PATH, policy: POLICY, attributionDays: 30 };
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function mockClient(overrides: Partial<PortalReferralClient> = {}): PortalReferralClient & {
  getProfile: ReturnType<typeof vi.fn>;
  getPerformance: ReturnType<typeof vi.fn>;
  createLink: ReturnType<typeof vi.fn>;
} {
  return {
    getProfile: vi.fn(async () => PROFILE),
    getPerformance: vi.fn(async () => PERFORMANCE),
    createLink: vi.fn(async () => PROFILE),
    ...overrides
  } as unknown as PortalReferralClient & {
    getProfile: ReturnType<typeof vi.fn>;
    getPerformance: ReturnType<typeof vi.fn>;
    createLink: ReturnType<typeof vi.fn>;
  };
}

function renderPanel(client: PortalReferralClient | null, sessionRef: string | null = SESSION) {
  return render(
    <ReferralRewardsPanel
      locale="zh"
      referralClient={client}
      sessionRef={sessionRef}
      sessionGeneration={1}
      onSessionInvalid={vi.fn()}
    />
  );
}

let visibility = "visible";
let online = true;

beforeEach(() => {
  visibility = "visible";
  online = true;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility as DocumentVisibilityState);
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("referral panel load states", () => {
  test("loading: shows the loading state while profile + performance are in flight", async () => {
    const profileGate = deferred<typeof PROFILE>();
    const performanceGate = deferred<typeof PERFORMANCE>();
    const client = mockClient({
      getProfile: vi.fn(() => profileGate.promise),
      getPerformance: vi.fn(() => performanceGate.promise)
    });
    renderPanel(client);
    expect(screen.getByText("正在加载推荐奖励…")).toBeInTheDocument();
    await act(async () => {
      profileGate.resolve(PROFILE);
      performanceGate.resolve(PERFORMANCE);
    });
    await screen.findByText("邀请好友，共享奖励");
  });

  test("success: ready state shows the hero, stats, and the invitation link", async () => {
    renderPanel(mockClient());
    await screen.findByText("邀请好友，共享奖励");
    expect(screen.getByText("有效注册")).toBeInTheDocument();
    // The link input is the only textbox; its aria-labelledby points at the
    // "我的推荐链接" heading (getByLabelText is ambiguous here because the
    // heading text also matches as a label).
    const linkInput = screen.getByRole("textbox") as HTMLInputElement;
    expect(linkInput.value).toBe(`https://flinkvpn.com${LINK_PATH}`);
    expect(screen.getByRole("button", { name: "复制邀请链接" })).toBeInTheDocument();
  });

  test("unavailable: not_found renders the program-closed state with no retry", async () => {
    const client = mockClient({
      getProfile: vi.fn(async () => {
        throw new PortalReferralClientError("not_found", false);
      })
    });
    renderPanel(client);
    await screen.findByText("推荐活动暂未开放。");
    expect(screen.queryByRole("button", { name: "重新加载" })).toBeNull();
  });

  test("unavailable: no client/session renders the program-closed state", async () => {
    renderPanel(null, null);
    await screen.findByText("推荐活动暂未开放。");
  });

  test("error: retryable failure shows the error text + retry; retry recovers", async () => {
    const getProfile = vi.fn()
      .mockRejectedValueOnce(new PortalReferralClientError("referral_unavailable", true))
      .mockResolvedValue(PROFILE);
    const client = mockClient({ getProfile });
    renderPanel(client);
    await screen.findByText("推荐奖励暂时无法加载，请稍后重试。");
    fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
    await screen.findByText("邀请好友，共享奖励");
    expect(getProfile).toHaveBeenCalledTimes(2);
  });

  test("error: non-retryable policy failure shows the error text but NO retry button", async () => {
    const client = mockClient({
      getProfile: vi.fn(async () => {
        throw new PortalReferralClientError("referral_policy_unavailable", false);
      })
    });
    renderPanel(client);
    await screen.findByText("推荐活动暂未开放，请稍后再试。");
    expect(screen.queryByRole("button", { name: "重新加载" })).toBeNull();
  });

  test("error: invalid_session surfaces the session-expired text", async () => {
    const client = mockClient({
      getProfile: vi.fn(async () => {
        throw new PortalReferralClientError("invalid_session", false);
      })
    });
    renderPanel(client);
    await screen.findByText("登录已过期，请重新登录。");
  });

  test("empty: ineligible account in ready state explains it cannot participate", async () => {
    const client = mockClient({
      getProfile: vi.fn(async () => ({
        eligible: false,
        linkPath: null,
        policy: null,
        attributionDays: null
      }))
    });
    renderPanel(client);
    await screen.findByText("邀请好友，共享奖励");
    expect(screen.getByText("当前账户暂不能参与推荐活动。")).toBeInTheDocument();
    // No link can be created for an ineligible account: the create button
    // renders but stays disabled.
    expect(screen.getByRole("button", { name: "生成推荐链接" })).toBeDisabled();
  });

  test("duplicate guard: repeated focus events while loading issue no second read", async () => {
    const profileGate = deferred<typeof PROFILE>();
    const performanceGate = deferred<typeof PERFORMANCE>();
    const client = mockClient({
      getProfile: vi.fn(() => profileGate.promise),
      getPerformance: vi.fn(() => performanceGate.promise)
    });
    renderPanel(client);
    expect(client.getProfile).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(client.getProfile).toHaveBeenCalledTimes(1);
    await act(async () => {
      profileGate.resolve(PROFILE);
      performanceGate.resolve(PERFORMANCE);
    });
    await screen.findByText("邀请好友，共享奖励");
    expect(client.getProfile).toHaveBeenCalledTimes(1);
  });

  test("timeout (real client): a hung referral read surfaces as a retryable panel error after 15 s", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    });
    const realClient = createPortalReferralClient({ fetchFn });
    renderPanel(realClient);
    expect(screen.getByText("正在加载推荐奖励…")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    // The state update already flushed inside act; assert synchronously
    // (findBy* polling cannot run under fake timers).
    expect(screen.getByText("推荐奖励暂时无法加载，请稍后重试。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重新加载" })).toBeInTheDocument();
  });
});
