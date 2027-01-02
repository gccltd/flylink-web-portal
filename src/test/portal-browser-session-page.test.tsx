import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { UserPortalPage } from "../features/user-portal/user-portal-page";
import { createLocalUserPortalClient } from "../features/user-portal/user-portal-preview-client";
import type { PortalSession } from "../features/user-portal/user-portal-client";
import type { PortalAccountEntitlement } from "../features/user-portal/user-portal-types";
import type { PortalDeferredTransition } from "../features/user-portal/commerce";
import { PORTAL_PAYMENT_RETURN_SESSION_STORAGE_KEY, PORTAL_REGISTRATION_SESSION_STORAGE_KEY } from "../features/user-portal/user-portal-types";

const session: PortalSession = { status: "authenticated_preview", transport: "cookie", sessionRef: `portalctx_${"a".repeat(64)}`, expiresAt: "2026-09-07T00:30:00.000Z", registeredAt: "2026-09-07T00:00:00.000Z", userRef: "test_account", displayName: "Test Account", authMode: "password", safety: { noAdminApi: true, noPublicAuthActivated: true, noRawPasswordReturned: true } };
function deferred<T>() { let resolve!: (value:T)=>void; let reject!: (error:unknown)=>void; const promise = new Promise<T>((yes,no)=>{resolve=yes;reject=no;}); return {promise,resolve,reject}; }
function client() { return { ...createLocalUserPortalClient(), restoreSession: vi.fn(async () => session as PortalSession | null), logout: vi.fn(async (_input: {sessionRef:string})=>{}), issueHumanChallenge: vi.fn(async () => ({ challengeId: "challenge_test", prompt: "1 + 2 = ?" })) }; }
async function clickAccountLogout() {
  const topbar = document.querySelector(".portal-v2-topbar") as HTMLElement;
  fireEvent.click(within(topbar).getByRole("button", { name: "账户菜单" }));
  const menu = await screen.findByRole("menu", { name: "账户菜单" });
  fireEvent.click(within(menu).getByRole("menuitem", { name: "退出登录" }));
}

beforeEach(() => { vi.stubGlobal("BroadcastChannel", undefined); });
afterEach(() => { cleanup(); window.sessionStorage.clear(); window.localStorage.clear(); window.history.replaceState(null,"","/"); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test("StrictMode restores once, reads fresh data and preserves safe wallet location without a login challenge", async () => {
  window.history.replaceState(null,"","/#portal=wallet");
  const c = client();
  render(<StrictMode><UserPortalPage portalClient={c}/></StrictMode>);
  await screen.findByRole("navigation", { name: "用户中心导航" });
  expect(c.restoreSession).toHaveBeenCalledTimes(1);
  expect(c.issueHumanChallenge).not.toHaveBeenCalled();
  // The topbar (page-title heading) loads on demand after session restore.
  expect((await screen.findAllByRole("heading", { name: "Coins 钱包", level: 1 })).length).toBeGreaterThan(0);
  expect(window.sessionStorage.length).toBe(0);
});

test("session restoration never blocks the login page; a failed restore is shown inline with retry", async () => {
  const c = client();
  c.restoreSession.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(null);
  render(<UserPortalPage portalClient={c}/>);
  expect(await screen.findByRole("button", {name:"登录"})).toBeInTheDocument();
  expect(screen.queryByText("正在恢复登录…")).not.toBeInTheDocument();
  expect(await screen.findByRole("alert")).toHaveTextContent("暂时无法恢复登录");
  expect(c.issueHumanChallenge).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", {name:"重试"}));
  await waitFor(()=>expect(c.restoreSession).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole("button", {name:"登录"})).toBeInTheDocument();
  expect(screen.queryByText("正在恢复登录…")).not.toBeInTheDocument();
});

test.each([false, true])("cookie mount removes only obsolete credential handoffs with pending logout=%s", async (pendingLogout) => {
  window.sessionStorage.setItem(PORTAL_PAYMENT_RETURN_SESSION_STORAGE_KEY, JSON.stringify({sessionRef:"obsolete_synthetic_credential"}));
  window.sessionStorage.setItem(PORTAL_REGISTRATION_SESSION_STORAGE_KEY, JSON.stringify({sessionRef:"obsolete_synthetic_credential"}));
  window.sessionStorage.setItem("gccwebos-portal-recharge-return-intent", "noncredential-intent");
  window.sessionStorage.setItem("unrelated-preference", "keep");
  if (pendingLogout) window.sessionStorage.setItem("gccwebos-portal-logout-pending-v1", session.sessionRef!);
  const c = client(); c.restoreSession.mockResolvedValue(null);
  render(<UserPortalPage portalClient={c}/>);
  await waitFor(() => expect(window.sessionStorage.getItem(PORTAL_REGISTRATION_SESSION_STORAGE_KEY)).toBeNull());
  expect(window.sessionStorage.getItem(PORTAL_PAYMENT_RETURN_SESSION_STORAGE_KEY)).toBeNull();
  expect(window.sessionStorage.getItem("gccwebos-portal-recharge-return-intent")).toBe("noncredential-intent");
  expect(window.sessionStorage.getItem("unrelated-preference")).toBe("keep");
  if (pendingLogout) expect(c.restoreSession).not.toHaveBeenCalled();
});

test("logout failure keeps private UI cleared and cannot bootstrap itself back into the session", async () => {
  const c = client();
  c.logout.mockRejectedValueOnce(new Error("offline"));
  render(<UserPortalPage portalClient={c}/>);
  const nav = await screen.findByRole("navigation", {name:"用户中心导航"});
  await clickAccountLogout();
  await waitFor(()=>expect(nav).not.toBeInTheDocument());
  expect(await screen.findByRole("alert")).toHaveTextContent("注销尚未完成");
  expect(c.restoreSession).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", {name:"重试注销"}));
  await screen.findByRole("button", {name:"登录"});
  expect(c.logout).toHaveBeenCalledTimes(2);
  expect(c.logout).toHaveBeenLastCalledWith({sessionRef:session.sessionRef});
});

test("reload while logout is unresolved retains only a public context and retries revocation, not bootstrap", async () => {
  const c = client(); c.logout.mockRejectedValueOnce(new Error("offline"));
  const first = render(<UserPortalPage portalClient={c}/>);
  await screen.findByRole("navigation",{name:"用户中心导航"});
  await clickAccountLogout();
  expect(await screen.findByRole("alert")).toHaveTextContent("注销尚未完成");
  expect(window.sessionStorage.getItem("gccwebos-portal-logout-pending-v1")).toBe(session.sessionRef);
  first.unmount();
  const next = client(); render(<UserPortalPage portalClient={next}/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("注销尚未完成");
  expect(next.restoreSession).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"重试注销"}));
  await screen.findByRole("button",{name:"登录"});
  expect(next.logout).toHaveBeenCalledWith({sessionRef:session.sessionRef});
  expect(window.sessionStorage.length).toBe(0);
});

test("stale pending logout can return to explicit login without restoring another tab or claiming revocation", async () => {
  const pendingKey = "gccwebos-portal-logout-pending-v1";
  const secondSession = { ...session, sessionRef: `portalctx_${"b".repeat(64)}`, userRef: "second_account" };
  window.sessionStorage.setItem(pendingKey, session.sessionRef!);
  const c = client();
  c.restoreSession.mockResolvedValue(secondSession);
  c.logout.mockRejectedValue(new Error("invalid_session"));
  const authenticate = vi.fn(async () => secondSession);
  render(<UserPortalPage portalClient={{ ...c, authenticate }} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("注销尚未完成");
  fireEvent.click(screen.getByRole("button", { name: "重试注销" }));
  await waitFor(() => expect(c.logout).toHaveBeenCalledTimes(1));
  fireEvent.click(await screen.findByRole("button", { name: "返回账号登录" }));
  await screen.findByRole("button", { name: "登录" });
  expect(screen.getByRole("alert")).toHaveTextContent("尚未确认");
  expect(c.restoreSession).not.toHaveBeenCalled();
  expect(c.logout).toHaveBeenCalledTimes(1);
  expect(window.sessionStorage.getItem(pendingKey)).toBe(session.sessionRef);
  expect(screen.queryByRole("navigation", { name: "用户中心导航" })).toBeNull();
  fireEvent.change(screen.getByLabelText("电子邮箱"), { target: { value: "test@example.invalid" } });
  fireEvent.change(screen.getByLabelText("密码"), { target: { value: "synthetic-password" } });
  fireEvent.change(screen.getByLabelText("安全验证"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "登录" }));
  await screen.findByRole("navigation", { name: "用户中心导航" });
  expect(authenticate).toHaveBeenCalledTimes(1);
  expect(c.restoreSession).not.toHaveBeenCalled();
  expect(window.sessionStorage.getItem(pendingKey)).toBeNull();
});

test("cross-tab invalidation clears private UI without revoking another tab's cookie", async () => {
  const channels: Array<{onmessage: ((event:MessageEvent)=>void)|null}> = [];
  class Channel { onmessage: ((event:MessageEvent)=>void)|null = null; constructor(){channels.push(this);} close(){} postMessage(){} }
  vi.stubGlobal("BroadcastChannel",Channel);
  const c = client(); render(<UserPortalPage portalClient={c}/>);
  await screen.findByRole("navigation",{name:"用户中心导航"});
  act(()=>channels[0].onmessage?.(new MessageEvent("message",{data:{type:"session-changed"}})));
  await screen.findByRole("button",{name:"登录"});
  expect(screen.queryByRole("navigation",{name:"用户中心导航"})).toBeNull();
  expect(c.logout).not.toHaveBeenCalled(); expect(c.restoreSession).toHaveBeenCalledTimes(1);
});

test("a late login response cannot revive a session invalidated by another tab", async () => {
  const channels: Array<{onmessage: ((event:MessageEvent)=>void)|null}> = [];
  class Channel { onmessage: ((event:MessageEvent)=>void)|null = null; constructor(){channels.push(this);} close(){} postMessage(){} }
  vi.stubGlobal("BroadcastChannel",Channel);
  const pending = deferred<PortalSession>(); const c = client(); c.restoreSession.mockResolvedValueOnce(null);
  const authenticate = vi.fn(()=>pending.promise);
  render(<UserPortalPage portalClient={{...c,authenticate}}/>);
  await screen.findByRole("button",{name:"登录"});
  fireEvent.change(screen.getByLabelText("电子邮箱"),{target:{value:"test@example.invalid"}});
  fireEvent.change(screen.getByLabelText("密码"),{target:{value:"synthetic-password"}});
  fireEvent.change(screen.getByLabelText("安全验证"),{target:{value:"3"}});
  fireEvent.click(screen.getByRole("button",{name:"登录"}));
  await waitFor(()=>expect(authenticate).toHaveBeenCalledTimes(1));
  act(()=>channels[0].onmessage?.(new MessageEvent("message",{data:{type:"session-changed"}})));
  await act(async()=>pending.resolve(session));
  expect(screen.queryByRole("navigation",{name:"用户中心导航"})).toBeNull();
});

test("a late bootstrap after unmount does not hydrate another mounted session", async () => {
  const pending = deferred<PortalSession|null>(); const c = client(); c.restoreSession.mockReturnValueOnce(pending.promise);
  const view = render(<UserPortalPage portalClient={c}/>); view.unmount();
  const next = client(); next.restoreSession.mockResolvedValueOnce(null);
  render(<UserPortalPage portalClient={next}/>);
  await screen.findByRole("button", {name:"登录"});
  await act(async()=>pending.resolve(session));
  expect(screen.queryByRole("navigation",{name:"用户中心导航"})).toBeNull();
});

test("normal login forwards remember-me, never a stored credential", async () => {
  const c = client(); c.restoreSession.mockResolvedValueOnce(null);
  const authenticate = vi.fn(async()=>session);
  render(<UserPortalPage portalClient={{...c,authenticate}}/>);
  await screen.findByRole("button",{name:"登录"});
  await waitFor(()=>expect(c.issueHumanChallenge).toHaveBeenCalled());
  fireEvent.change(screen.getByLabelText("电子邮箱"),{target:{value:"test@example.invalid"}});
  fireEvent.change(screen.getByLabelText("密码"),{target:{value:"test-password"}});
  fireEvent.change(screen.getByLabelText("安全验证"),{target:{value:"3"}});
  fireEvent.click(screen.getByRole("checkbox",{name:"记住我"}));
  fireEvent.click(screen.getByRole("button",{name:"登录"}));
  await waitFor(()=>expect(authenticate).toHaveBeenCalledWith(expect.objectContaining({rememberMe:true})));
  expect(window.sessionStorage.length).toBe(0);
});

test("successful login survives its own real-model broadcast after a rejected human challenge", async () => {
  const channels = new Set<Channel>();
  class Channel {
    onmessage: ((event: MessageEvent) => void) | null = null;
    constructor(readonly name: string) { channels.add(this); }
    close() { channels.delete(this); }
    postMessage(data: unknown) {
      for (const recipient of channels) {
        if (recipient === this || recipient.name !== this.name) continue;
        queueMicrotask(() => { if (channels.has(recipient)) recipient.onmessage?.(new MessageEvent("message", { data })); });
      }
    }
  }
  vi.stubGlobal("BroadcastChannel", Channel);
  const c = client(); c.restoreSession.mockResolvedValueOnce(null);
  const authenticate = vi.fn()
    .mockRejectedValueOnce(new Error("human_verification_failed"))
    .mockResolvedValueOnce(session);
  render(<UserPortalPage portalClient={{ ...c, authenticate }} />);
  await screen.findByRole("button", { name: "登录" });
  fireEvent.change(screen.getByLabelText("电子邮箱"), { target: { value: "test@example.invalid" } });
  fireEvent.change(screen.getByLabelText("密码"), { target: { value: "synthetic-password" } });
  fireEvent.change(screen.getByLabelText("安全验证"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "登录" }));
  await waitFor(() => expect(c.issueHumanChallenge).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole("button", { name: "登录" })).toBeEnabled());
  fireEvent.change(screen.getByLabelText("安全验证"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "登录" }));
  await screen.findByRole("navigation", { name: "用户中心导航" });
  expect(authenticate).toHaveBeenCalledTimes(2);
  expect(c.restoreSession).toHaveBeenCalledTimes(1);
  expect(c.issueHumanChallenge).toHaveBeenCalledTimes(2);
});

test("concept topbar: brand in header, bell opens the notification panel (not orders), help opens support, user menu signs out", async () => {
  const c = client();
  render(<UserPortalPage portalClient={c} />);
  await screen.findByRole("navigation", { name: "用户中心导航" });
  const topbar = document.querySelector(".portal-v2-topbar");
  expect(topbar).not.toBeNull();
  expect(within(topbar as HTMLElement).getByText("FlinkVPN")).toBeInTheDocument();
  expect(within(topbar as HTMLElement).getByText("用户中心")).toBeInTheDocument();
  // The bell is the message notification center (aggregated from
  // support tickets + order/credit events): clicking it opens the
  // panel in place and must not navigate to the orders table.
  const bell = within(topbar as HTMLElement).getByRole("button", { name: /消息通知/ });
  const hashBefore = window.location.hash;
  fireEvent.click(bell);
  const panel = await screen.findByRole("dialog", { name: "消息通知" });
  expect(panel).toBeInTheDocument();
  expect(window.location.hash).toBe(hashBefore);
  expect(screen.queryByRole("heading", { name: "订单流水" })).toBeNull();
  // Unread badge, when present, matches the unread items in the panel.
  const badge = bell.querySelector("[data-unread-badge]");
  const unreadItems = panel.querySelectorAll(".portal-v2-notification-item.unread");
  expect(badge ? Number(badge.getAttribute("data-unread-badge")) : 0).toBe(unreadItems.length);
  fireEvent.click(bell);
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "消息通知" })).toBeNull());
  fireEvent.click(within(topbar as HTMLElement).getByRole("button", { name: "询问 AI" }));
  await waitFor(() => expect(
    within(topbar as HTMLElement).getByRole("heading", { name: "支持中心" })
  ).toBeInTheDocument());
  fireEvent.click(within(topbar as HTMLElement).getByRole("button", { name: "账户菜单" }));
  const menu = await screen.findByRole("menu", { name: "账户菜单" });
  expect(within(menu).getByText("Test Account")).toBeInTheDocument();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "退出登录" }));
  await waitFor(() => expect(c.logout).toHaveBeenCalledTimes(1));
});

const entitledFixture: PortalAccountEntitlement = {
  entitlementRef: "ent_preview_yearly_001",
  plan: "yearly",
  status: "active",
  usable: true,
  validUntil: "2027-10-14T00:00:00.000Z",
  quota: { trafficGb: 200 }
};

function entitledClient() {
  const c = client();
  const realFetchCurrentState = c.fetchCurrentState.bind(c);
  c.fetchCurrentState = vi.fn(async (...args: Parameters<typeof realFetchCurrentState>) => {
    const state = await realFetchCurrentState(...args);
    return { ...state, accountEntitlements: [entitledFixture] };
  });
  return c;
}

test("wallet-first Dashboard treats an available current resource as an active plan", async () => {
  window.history.replaceState(null, "", "/#portal=dashboard");
  const c = client();
  c.commerceModel = {
    getCommerceModel: vi.fn(async () => "wallet_first_unique_v1" as const)
  };
  c.fetchSecurityState = vi.fn(async () => ({
    authenticatorBound: false,
    initialAccount: false,
    passkeyEnabled: false,
    passkeyExported: false,
    setupRequired: false
  }));
  c.fetchCurrentResource = vi.fn(async () => ({
    state: "available" as const,
    plan: {
      id: "monthly_basic",
      durationDays: 30,
      monthlyTrafficGb: 50
    },
    validUntil: "2027-10-14T00:00:00.000Z",
    setupAvailable: false
  }));

  render(<UserPortalPage portalClient={c} />);
  await screen.findByRole("navigation", { name: "用户中心导航" });
  await waitFor(() => expect(c.fetchCurrentResource).toHaveBeenCalledWith({
    sessionRef: session.sessionRef
  }));

  const renewButton = await screen.findByRole("button", { name: "选择续费套餐" });
  expect(renewButton).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "一键续费" })).not.toBeInTheDocument();
  fireEvent.click(renewButton);
  await waitFor(() => expect(window.location.hash).toBe("#portal=marketplace"));
});

test("wallet-first Orders shows server-projected service transition history", async () => {
  window.history.replaceState(null, "", "/#portal=orders");
  const c = client();
  c.commerceModel = {
    getCommerceModel: vi.fn(async () => "wallet_first_unique_v1" as const)
  };
  c.fetchSecurityState = vi.fn(async () => ({
    authenticatorBound: false,
    initialAccount: false,
    passkeyEnabled: false,
    passkeyExported: false,
    setupRequired: false
  }));
  c.fetchCurrentResource = vi.fn(async () => ({
    state: "available" as const,
    plan: {
      id: "monthly_basic",
      durationDays: 30,
      monthlyTrafficGb: 50
    },
    validUntil: "2027-10-14T00:00:00.000Z",
    setupAvailable: false
  }));
  const transition: PortalDeferredTransition = {
    transitionRef: "transition_wallet_first_orders_1",
    offer: {
      offerRef: "offer_annual_orders_test",
      offerVersionRef: "offer_version_annual_orders_test",
      category: "plan",
      title: { zh: "年度套餐", en: "Annual plan" },
      summary: { zh: "年度服务", en: "Annual service" },
      importantNotices: { zh: [], en: [] },
      baseCoinUnits: 200,
      referencePrice: { currency: "CNY", amountMinor: 20_000 },
      acceptedCoinTypes: ["paid_coins"],
      delivery: {
        kind: "subscription_plan",
        durationDays: 365,
        monthlyTrafficGb: 200,
        trafficGb: null,
        neverExpires: false,
        discountBasisPoints: 0
      }
    },
    amountUnits: 200,
    flowKind: "scheduled_switch",
    scheduledFor: "2027-08-13T00:00:00.000Z",
    state: "reserved",
    safeCode: null,
    reservedAt: "2026-08-13T00:00:00.000Z",
    settledAt: null,
    createdAt: "2026-08-13T00:00:00.000Z",
    updatedAt: "2026-08-13T00:00:00.000Z"
  };
  const listDeferredTransitions = vi.fn(async () => [transition]);
  c.walletFirstCommerce = {
    listDeferredTransitions
  } as unknown as NonNullable<typeof c.walletFirstCommerce>;

  render(<UserPortalPage portalClient={c} />);
  await screen.findByRole("navigation", { name: "用户中心导航" });
  expect(await screen.findByRole("heading", { name: "服务切换记录" })).toBeInTheDocument();
  expect(await screen.findByText("年度套餐")).toBeInTheDocument();
  expect(screen.getByText("已预留，等待执行")).toBeInTheDocument();
  expect(listDeferredTransitions).toHaveBeenCalledWith({ sessionRef: session.sessionRef });
  expect(screen.queryByRole("button", { name: "取消预留" })).not.toBeInTheDocument();
});

test("restore with an active entitlement lands on the dashboard when no view was requested", async () => {
  const c = entitledClient();
  render(<UserPortalPage portalClient={c} />);
  await screen.findByRole("navigation", { name: "用户中心导航" });
  await waitFor(() => expect(window.location.hash).toBe("#portal=dashboard"));
  expect(screen.getAllByRole("heading", { name: "账户概览", level: 1 }).length).toBeGreaterThan(0);
});

test.each([390, 1280])("Dashboard keeps the same concept hierarchy at %i px", async (width) => {
  const previousWidth = window.innerWidth;
  const previousMatchMedia = window.matchMedia;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "matchMedia", { configurable: true, value: undefined });
  window.history.replaceState(null, "", "/#portal=dashboard");

  try {
    const c = entitledClient();
    render(<UserPortalPage portalClient={c} />);
    const navigation = await screen.findByRole("navigation", { name: "用户中心导航" });
    // Wallet/orders merge (2026-12-12): no "我的订单" nav entry. Orders
    // and Wallet activity share the merged page reached from the wallet.
    // Gift card redemption (batch 4) adds the "礼品卡" entry after wallet;
    // the support entry left the nav (2026-12-12): the floating robot
    // button opens the AI support drawer instead.
    expect(within(navigation).getAllByRole("button")).toHaveLength(6);
    expect(within(navigation).queryByRole("button", { name: "支持中心" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /支持中心/ })).toBeInTheDocument();
    expect(within(navigation).queryByRole("button", { name: "我的订单" })).not.toBeInTheDocument();
    expect(within(navigation).getByRole("button", { name: "礼品卡" })).toBeInTheDocument();
    expect(within(navigation).getByRole("button", { name: "推荐" })).toBeInTheDocument();

    expect(await screen.findByRole("region", { name: "账户总览" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "近期订单" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "账户 Coins" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "指导中心" })).toBeInTheDocument();

    expect(document.querySelector(".portal-v2-metric-grid[aria-label='账户指标']")).toBeNull();
    expect(document.querySelector(".portal-v2-subscription-panel")).toBeNull();
    expect(document.querySelector(".portal-v2-dashboard-usage")).toBeNull();
  } finally {
    cleanup();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: previousWidth });
    Object.defineProperty(window, "matchMedia", { configurable: true, value: previousMatchMedia });
  }
});


test("restore without an active entitlement stays on the start guide when no view was requested", async () => {
  const c = client();
  render(<UserPortalPage portalClient={c} />);
  await screen.findByRole("navigation", { name: "用户中心导航" });
  await waitFor(() => expect(window.location.hash).toBe("#portal=start"));
  expect(screen.getAllByRole("heading", { name: "指导中心", level: 1 }).length).toBeGreaterThan(0);
});

test("restore with an active entitlement respects an explicit #portal=start in the URL", async () => {
  window.history.replaceState(null, "", "/#portal=start");
  const c = entitledClient();
  render(<UserPortalPage portalClient={c} />);
  await screen.findByRole("navigation", { name: "用户中心导航" });
  await waitFor(() => expect(window.location.hash).toBe("#portal=start"));
  expect(screen.getAllByRole("heading", { name: "指导中心", level: 1 }).length).toBeGreaterThan(0);
});
