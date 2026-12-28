import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  detectNotificationDevicePlatform,
  isVersionNotification,
  notificationTarget,
  resolveNotificationDownloadHref,
  PORTAL_OFFICIAL_DOWNLOAD_URL,
  type PortalNotification,
} from "../features/user-portal/notifications/portal-notifications";
import { createPortalNotificationsClient } from "../features/user-portal/notifications/notifications-client";
import { PortalNotificationBell } from "../features/user-portal/notifications/portal-notification-bell";
import { parsePortalHash } from "../features/user-portal/portal-browser-session";

afterEach(() => { cleanup(); });

function notification(overrides: Partial<PortalNotification>): PortalNotification {
  return {
    id: "ntf_1",
    kind: "announcement",
    titleZh: "公告标题",
    titleEn: "Announcement",
    bodyZh: "公告正文",
    bodyEn: "Announcement body",
    actionType: null,
    actionRef: null,
    actionUrl: null,
    appVersion: null,
    versionCode: null,
    downloadUrl: null,
    createdAtMs: Date.parse("2026-12-28T01:00:00.000Z"),
    read: false,
    ...overrides,
  };
}

const windowsVersion = notification({
  id: "ntf_ver_win",
  kind: "version",
  titleZh: "新版本 v0.2.12 已发布",
  titleEn: "Version v0.2.12 is available",
  actionType: "download",
  actionRef: "windows",
  appVersion: "0.2.12",
  downloadUrl: "https://downloads.example.com/FlyLink-0.2.12.msi",
});
const macosVersion = notification({
  id: "ntf_ver_mac",
  kind: "version",
  titleZh: "新版本 v0.2.12 已发布",
  titleEn: "Version v0.2.12 is available",
  actionType: "download",
  actionRef: "macos",
  appVersion: "0.2.12",
  downloadUrl: "https://downloads.example.com/FlyLink-0.2.12.dmg",
});

describe("portal notification targets and download selection", () => {
  test("routes support/order/wallet/external/announcement entries", () => {
    expect(notificationTarget(notification({
      kind: "support", actionType: "support", actionRef: "supt_abc123_def456",
    }))).toEqual({ type: "support", ticketId: "supt_abc123_def456" });
    expect(notificationTarget(notification({ kind: "support" })))
      .toEqual({ type: "support", ticketId: null });
    expect(notificationTarget(notification({ kind: "order" }))).toEqual({ type: "orders" });
    expect(notificationTarget(notification({ kind: "wallet" }))).toEqual({ type: "wallet" });
    expect(notificationTarget(notification({
      kind: "announcement", actionType: "url", actionUrl: "https://flinkvpn.com/news",
    }))).toEqual({ type: "external", url: "https://flinkvpn.com/news" });
    // Non-https action URLs never become a navigation target.
    expect(notificationTarget(notification({
      kind: "announcement", actionType: "url", actionUrl: "javascript:alert(1)",
    }))).toEqual({ type: "none" });
    expect(notificationTarget(notification({}))).toEqual({ type: "none" });
    expect(isVersionNotification(windowsVersion)).toBe(true);
    expect(notificationTarget(windowsVersion)).toEqual({ type: "none" });
  });

  test("detects the visiting desktop platform from the user agent", () => {
    expect(detectNotificationDevicePlatform(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("windows");
    expect(detectNotificationDevicePlatform(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("macos");
    expect(detectNotificationDevicePlatform(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBeNull();
    expect(detectNotificationDevicePlatform(
      "Mozilla/5.0 (X11; Linux x86_64)")).toBeNull();
    expect(detectNotificationDevicePlatform(undefined)).toBeNull();
  });

  test("picks the device-matched installer, else the official download area", () => {
    const both = [windowsVersion, macosVersion];
    // Own entry matches the device: its backend downloadUrl wins.
    expect(resolveNotificationDownloadHref(windowsVersion, both, "windows"))
      .toBe("https://downloads.example.com/FlyLink-0.2.12.msi");
    // Entry targets the other platform: the sibling for this device wins.
    expect(resolveNotificationDownloadHref(windowsVersion, both, "macos"))
      .toBe("https://downloads.example.com/FlyLink-0.2.12.dmg");
    expect(resolveNotificationDownloadHref(macosVersion, both, "windows"))
      .toBe("https://downloads.example.com/FlyLink-0.2.12.msi");
    // Unknown device: never guess an installer.
    expect(resolveNotificationDownloadHref(windowsVersion, both, null))
      .toBe(PORTAL_OFFICIAL_DOWNLOAD_URL);
    // No downloadUrl for this device: official download area.
    expect(resolveNotificationDownloadHref(
      notification({ kind: "version", actionRef: "windows" }), [], "windows"))
      .toBe(PORTAL_OFFICIAL_DOWNLOAD_URL);
    expect(resolveNotificationDownloadHref(windowsVersion, [windowsVersion], "macos"))
      .toBe(PORTAL_OFFICIAL_DOWNLOAD_URL);
  });

  test("the notifications deep link parses as its own view", () => {
    expect(parsePortalHash("#portal=notifications").view).toBe("notifications");
    expect(parsePortalHash("#portal=notifications&bogus=1").view).toBe("start");
  });
});

describe("portal notifications client (frozen backend contract)", () => {
  function mockFetch(handler: (url: string, init: RequestInit) => unknown) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      calls.push({ url, init });
      return new Response(JSON.stringify(handler(url, init)), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    return { calls, fetchFn: fetchFn as unknown as typeof fetch };
  }

  test("list/unread-count/mark-read/mark-all hit the contract paths", async () => {
    const { calls, fetchFn } = mockFetch((url) => {
      if (url.startsWith("/api/portal/notifications?")) {
        return { notifications: [windowsVersion], nextCursor: "cursor_1", unreadCount: 3 };
      }
      if (url.startsWith("/api/portal/notifications/unread-count")) return { unreadCount: 3 };
      return { ok: true, unreadCount: 2 };
    });
    const client = createPortalNotificationsClient({ fetchFn });
    const page = await client.list({ sessionRef: "cognito_read_only", cursor: "cursor_0" });
    expect(page.notifications[0].id).toBe("ntf_ver_win");
    expect(page.nextCursor).toBe("cursor_1");
    expect(page.unreadCount).toBe(3);
    expect(calls[0].url).toBe(
      "/api/portal/notifications?limit=20&platform=web&cursor=cursor_0");
    expect(await client.unreadCount({ sessionRef: "cognito_read_only" })).toBe(3);
    expect(calls[1].url).toBe("/api/portal/notifications/unread-count?platform=web");
    expect(await client.markRead({
      sessionRef: "cognito_read_only", notificationId: "ntf_ver_win",
    })).toBe(2);
    expect(calls[2].url).toBe("/api/portal/notifications/ntf_ver_win/read");
    expect(calls[2].init.method).toBe("POST");
    expect(new Headers(calls[2].init.headers).get("idempotency-key")).toBeTruthy();
    expect(await client.markAllRead({ sessionRef: "cognito_read_only" })).toBe(2);
    expect(calls[3].url).toBe("/api/portal/notifications/read-all");
  });

  test("a malformed payload fails closed instead of inventing entries", async () => {
    const { fetchFn } = mockFetch(() => ({ notifications: [{ id: "x" }], unreadCount: 1 }));
    const client = createPortalNotificationsClient({ fetchFn });
    await expect(client.list({ sessionRef: "cognito_read_only" })).rejects.toThrow();
  });
});

describe("portal notification bell drawer", () => {
  function renderBell(overrides: Partial<Parameters<typeof PortalNotificationBell>[0]> = {}) {
    const props = {
      locale: "zh" as const,
      notifications: [windowsVersion, macosVersion],
      unreadCount: 2,
      devicePlatform: "windows" as const,
      onSelect: vi.fn(),
      onMarkRead: vi.fn(),
      onMarkAllRead: vi.fn(),
      ...overrides,
    };
    render(<PortalNotificationBell {...props} />);
    return props;
  }

  test("version entries render a blue pill download button, not nested buttons", () => {
    const props = renderBell();
    fireEvent.click(screen.getByRole("button", { name: "消息通知，2 条未读" }));
    const panel = screen.getByRole("dialog", { name: "消息通知" });
    const pills = within(panel).getAllByRole("link", { name: /下载更新/ });
    expect(pills).toHaveLength(2);
    // Windows device: both entries resolve to the MSI address.
    for (const pill of pills) {
      expect(pill.getAttribute("href"))
        .toBe("https://downloads.example.com/FlyLink-0.2.12.msi");
      expect(pill.classList.contains("portal-v2-notification-download")).toBe(true);
      // The pill is a sibling of the entry button, never inside one.
      expect(pill.closest("button")).toBeNull();
    }
    fireEvent.click(pills[0]);
    expect(props.onMarkRead).toHaveBeenCalledWith(windowsVersion);
    expect(props.onSelect).not.toHaveBeenCalled();
  });

  test("unknown device platform falls back to the official download area", () => {
    renderBell({ devicePlatform: null, locale: "en" });
    fireEvent.click(screen.getByRole("button", { name: "Notifications, 2 unread" }));
    const panel = screen.getByRole("dialog", { name: "Notifications" });
    for (const pill of within(panel).getAllByRole("link", { name: /Download update/ })) {
      expect(pill.getAttribute("href")).toBe(PORTAL_OFFICIAL_DOWNLOAD_URL);
    }
  });

  test("badge is hidden until the first count and caps at 99+", () => {
    const { rerender } = render(
      <PortalNotificationBell
        locale="zh" notifications={[]} unreadCount={null}
        onSelect={vi.fn()} onMarkRead={vi.fn()} onMarkAllRead={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "消息通知" })
      .querySelector("[data-unread-badge]")).toBeNull();
    rerender(
      <PortalNotificationBell
        locale="zh" notifications={[]} unreadCount={150}
        onSelect={vi.fn()} onMarkRead={vi.fn()} onMarkAllRead={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "消息通知，150 条未读" })
      .querySelector("[data-unread-badge]")?.textContent).toBe("99+");
  });

  test("openSignal opens the drawer (deep link) and refreshes", () => {
    const onOpen = vi.fn();
    const { rerender } = render(
      <PortalNotificationBell
        locale="zh" notifications={[]} unreadCount={0} openSignal={0}
        onOpen={onOpen}
        onSelect={vi.fn()} onMarkRead={vi.fn()} onMarkAllRead={vi.fn()}
      />,
    );
    expect(screen.queryByRole("dialog", { name: "消息通知" })).toBeNull();
    rerender(
      <PortalNotificationBell
        locale="zh" notifications={[]} unreadCount={0} openSignal={1}
        onOpen={onOpen}
        onSelect={vi.fn()} onMarkRead={vi.fn()} onMarkAllRead={vi.fn()}
      />,
    );
    expect(screen.getByRole("dialog", { name: "消息通知" })).toBeTruthy();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  test("announcement click marks read in place; support click selects", () => {
    const announcement = notification({ id: "ntf_ann" });
    const support = notification({
      id: "ntf_sup", kind: "support", titleZh: "客服已回复你的工单",
      actionType: "support", actionRef: "supt_abc123_def456",
    });
    const props = renderBell({ notifications: [announcement, support], unreadCount: 2 });
    fireEvent.click(screen.getByRole("button", { name: "消息通知，2 条未读" }));
    const panel = screen.getByRole("dialog", { name: "消息通知" });
    fireEvent.click(within(panel).getByRole("button", { name: /公告标题/ }));
    expect(props.onMarkRead).toHaveBeenCalledWith(announcement);
    expect(screen.getByRole("dialog", { name: "消息通知" })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: /客服已回复你的工单/ }));
    expect(props.onSelect).toHaveBeenCalledWith(support);
  });

  test("load failure is stated, not shown as an empty feed", () => {
    renderBell({ notifications: [], unreadCount: null, loadError: true });
    fireEvent.click(screen.getByRole("button", { name: "消息通知" }));
    const panel = screen.getByRole("dialog", { name: "消息通知" });
    expect(within(panel).getByText("通知读取失败，请稍后重试。")).toBeTruthy();
    expect(within(panel).queryByText(/暂无通知/)).toBeNull();
  });
});
