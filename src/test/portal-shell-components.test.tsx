import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Gift, LayoutGrid, ReceiptText, ShoppingBag, WalletCards, Wifi } from "lucide-react";
import { PortalAppShell } from "../features/user-portal/layout/portal-app-shell";
import { PortalSidebar } from "../features/user-portal/layout/portal-sidebar";
import { PortalTopbar } from "../features/user-portal/layout/portal-topbar";

afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

describe("Portal desktop shell components", () => {
  test("composes the sidebar and main content without changing the theme contract", () => {
    render(
      <PortalAppShell
        theme="dark"
        sidebar={<aside aria-label="sidebar">Navigation</aside>}
        mainClassName="portal-v2-main-payment"
      >
        <h1>Account overview</h1>
      </PortalAppShell>
    );

    expect(document.querySelector(".portal-v2-shell")?.getAttribute("data-portal-theme")).toBe("dark");
    expect(document.querySelector(".portal-v2-shell")?.classList.contains("portal-v2-shell-payment")).toBe(true);
    expect(document.querySelector(".portal-v2-shell")?.classList.contains("portal-v2-shell--web")).toBe(false);
    expect(screen.getByLabelText("sidebar")).toBeTruthy();
    expect(screen.getByRole("main").className).toContain("portal-v2-main-payment");
    expect(screen.getByRole("heading", { name: "Account overview" })).toBeTruthy();
  });


  test("identifies only /web as the redesigned desktop shell", () => {
    window.history.replaceState(null, "", "/web/");
    render(
      <PortalAppShell theme="dark" sidebar={<aside>Navigation</aside>}>
        <h1>Dashboard</h1>
      </PortalAppShell>
    );
    expect(document.querySelector(".portal-v2-shell--web")).not.toBeNull();
  });

  test("renders the supplied F brand mark on the left, not the user-avatar button", () => {
    const topbar = () => <PortalTopbar
      locale="zh" pageTitle="账户概览" mobileTitle="概览"
      supportActive={false} orderSearch=""
      onOrderSearchChange={vi.fn()} onSearchSubmit={vi.fn()}
      notificationsClient={null} notificationSessionRef={null}
      notificationSessionGeneration={0} notificationsDeepLinkActive={false}
      onNotificationsDeepLinkHandled={vi.fn()}
      onNotificationSelect={vi.fn()} onSupportUnreadCountChange={vi.fn()}
      onOpenSupport={vi.fn()} onOpenProfile={vi.fn()}
      onOpenReferrals={vi.fn()} onOpenSettings={vi.fn()}
      userDisplayName="portal_9087" userMenuOpen={false}
      onUserMenuOpenChange={vi.fn()} onLogout={vi.fn()}
      theme="dark" onLocaleChange={vi.fn()} onThemeChange={vi.fn()}
      preferencesLabel="偏好" languageLabel="语言" themeLabel="主题"
    />;

    window.history.replaceState(null, "", "/web/");
    const web = render(topbar());
    expect(web.container.querySelector(".portal-v2-topbar-brand img")?.getAttribute("src"))
      .toBe("/web/portal-brand-f.webp");
    expect(web.container.querySelector(".portal-v2-topbar-user-button .portal-v2-user-avatar svg")).not.toBeNull();
    expect(web.container.querySelector(".portal-v2-topbar-user-button img")).toBeNull();
    web.unmount();

    window.history.replaceState(null, "", "/portal/");
    const legacy = render(topbar());
    expect(legacy.container.querySelector(".portal-v2-topbar-brand img")).toBeNull();
    expect(legacy.container.querySelector(".portal-v2-topbar-user-button .portal-avatar")?.textContent).toBe("P");
  });

  test("renders six primary navigation entries including referrals without account actions", () => {
    const onNavigate = vi.fn();
    render(
      <PortalSidebar
        locale="zh"
        groups={[{
          id: "primary",
          label: "主导航",
          items: [
            { id: "dashboard", label: "概览", description: "账户总览", icon: LayoutGrid },
            { id: "marketplace", label: "套餐商城", description: "浏览套餐", icon: ShoppingBag },
            { id: "orders", label: "我的订单", description: "查看订单", icon: ReceiptText },
            { id: "wallet", label: "钱包余额", description: "Coins 余额", icon: WalletCards },
            { id: "referrals", label: "推荐", description: "邀请好友", icon: Gift },
            { id: "start", label: "订阅使用指南", description: "客户端连接步骤", icon: Wifi }
          ]
        }]}
        activeView="orders"
        walletBalance={1200}
        onNavigate={onNavigate}
      />
    );

    const navigation = screen.getByRole("navigation", { name: "用户中心导航" });
    expect(within(navigation).getAllByRole("button")).toHaveLength(6);
    expect(screen.getByRole("button", { name: "我的订单" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByText("Coins · 1200")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "个人资料" })).toBeNull();
    expect(screen.queryByRole("button", { name: "退出登录" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "概览" }));
    expect(onNavigate).toHaveBeenCalledWith("dashboard");
    fireEvent.click(screen.getByRole("button", { name: "推荐" }));
    expect(onNavigate).toHaveBeenCalledWith("referrals");
  });

  test("renders a browser-first global header with working notifications, help, account menu, and no window controls", async () => {
    const onNotificationSelect = vi.fn();
    const onOpenSupport = vi.fn();
    const onOpenProfile = vi.fn();
    const onOpenReferrals = vi.fn();
    const onOpenSettings = vi.fn();
    const onUserMenuOpenChange = vi.fn();
    const onLogout = vi.fn();

    render(
      <PortalTopbar
        locale="zh"
        pageTitle="账户概览"
        mobileTitle="概览"
        supportActive={false}
        orderSearch=""
        onOrderSearchChange={vi.fn()}
        onSearchSubmit={vi.fn()}
        notificationsClient={{
          list: vi.fn(async () => ({
            notifications: [{
              id: "ntf_support_1", kind: "support",
              titleZh: "客服已回复你的工单", titleEn: "Support replied to your ticket",
              bodyZh: "客户端导入", bodyEn: "Client import",
              actionType: "support", actionRef: "supt_abc123_def456",
              actionUrl: null, appVersion: null, versionCode: null,
              downloadUrl: null, createdAtMs: Date.parse("2026-12-12T01:00:00.000Z"),
              read: false
            }],
            nextCursor: null, unreadCount: 1,
          })),
          unreadCount: vi.fn(async () => 1),
          markRead: vi.fn(async () => 0),
          markAllRead: vi.fn(async () => 0),
        }}
        notificationSessionRef="cognito_read_only"
        notificationSessionGeneration={0}
        notificationsDeepLinkActive={false}
        onNotificationsDeepLinkHandled={vi.fn()}
        onNotificationSelect={onNotificationSelect}
        onSupportUnreadCountChange={vi.fn()}
        onOpenSupport={onOpenSupport}
        onOpenProfile={onOpenProfile}
        onOpenReferrals={onOpenReferrals}
        onOpenSettings={onOpenSettings}
        userDisplayName="portal_9087"
        userMenuOpen
        onUserMenuOpenChange={onUserMenuOpenChange}
        onLogout={onLogout}
        theme="dark"
        onLocaleChange={vi.fn()}
        onThemeChange={vi.fn()}
        preferencesLabel="显示偏好"
        languageLabel="语言"
        themeLabel="主题"
      />
    );

    expect(screen.getByText("FlinkVPN")).toBeTruthy();
    expect(screen.getByText("用户中心")).toBeTruthy();
    // The bell is the message notification center, not an orders
    // shortcut: it opens the panel in place and shows the unread count.
    const bell = await screen.findByRole("button", { name: "消息通知，1 条未读" });
    expect(bell.querySelector("[data-unread-badge]")?.textContent).toBe("1");
    fireEvent.click(bell);
    const panel = screen.getByRole("dialog", { name: "消息通知" });
    expect(await within(panel).findByText("客服已回复你的工单")).toBeTruthy();
    vi.useFakeTimers();
    fireEvent.click(within(panel).getByRole("button", { name: /客服已回复你的工单/ }));
    expect(onNotificationSelect).toHaveBeenCalledTimes(1);
    expect(onNotificationSelect.mock.calls[0][0].actionRef).toBe("supt_abc123_def456");
    // Drawer slides out over 200ms before unmounting.
    act(() => { vi.advanceTimersByTime(200); });
    vi.useRealTimers();
    expect(screen.queryByRole("dialog", { name: "消息通知" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "询问 AI" }));
    expect(onOpenSupport).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("menuitem", { name: "个人资料" }));
    expect(onUserMenuOpenChange).toHaveBeenLastCalledWith(false);
    expect(onOpenProfile).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("menuitem", { name: "推荐奖励" }));
    expect(onOpenReferrals).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("menuitem", { name: "设置" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("menuitem", { name: "退出登录" }));
    expect(onUserMenuOpenChange).toHaveBeenLastCalledWith(false);
    expect(onLogout).toHaveBeenCalledTimes(1);

    expect(screen.queryByRole("button", { name: /minimize|maximize|close window/i })).toBeNull();
    expect(screen.queryByRole("searchbox", { name: "订单搜索" })).toBeNull();
  });

  test("keeps the compact Web brand mark and removes the lower sidebar mascot scene", () => {
    window.history.replaceState(null, "", "/web/");
    const view = render(
      <PortalSidebar
        locale="zh"
        groups={[{
          id: "primary",
          label: "主导航",
          items: [
            { id: "dashboard", label: "概览", description: "账户总览", icon: LayoutGrid }
          ]
        }]}
        activeView="dashboard"
        walletBalance={null}
        onNavigate={vi.fn()}
      />
    );

    expect(view.container.querySelector(".portal-sidebar-brand img")?.getAttribute("src"))
      .toBe("/web/portal-brand-f.webp");
    expect(view.container.querySelector(".portal-sidebar-scene")).toBeNull();
    expect(view.container.querySelectorAll(".portal-sidebar-brand img")).toHaveLength(1);
  });

});
