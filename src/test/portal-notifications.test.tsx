import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
import {
  createHttpUserPortalClient,
  mapCognitoMoneyWrite,
  mapCognitoReadPath,
} from "../features/user-portal/user-portal-http";
import { PortalNotificationCenter } from "../features/user-portal/notifications/portal-notification-center";
import { createLocalUserPortalClient } from "../features/user-portal/user-portal-preview-client";
import { UserPortalPage } from "../features/user-portal/user-portal-page";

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

// Backend-real version shape: actionType "download_update",
// actionRef "windows:0.2.12", GitHub release downloadUrl.
const WINDOWS_MSI = "https://github.com/gccltd/flylink-desktop/releases/download/v0.2.12/FlyLink_0.2.12_x64_en-US.msi";
const MACOS_DMG = "https://github.com/gccltd/flylink-desktop/releases/download/v0.2.12/FlyLink_0.2.12_universal.dmg";
const windowsVersion = notification({
  id: "ntf_ver_win",
  kind: "version",
  titleZh: "新版本 v0.2.12 已发布",
  titleEn: "Version v0.2.12 is available",
  actionType: "download_update",
  actionRef: "windows:0.2.12",
  appVersion: "0.2.12",
  downloadUrl: WINDOWS_MSI,
});
const macosVersion = notification({
  id: "ntf_ver_mac",
  kind: "version",
  titleZh: "新版本 v0.2.12 已发布",
  titleEn: "Version v0.2.12 is available",
  actionType: "download_update",
  actionRef: "macos:0.2.12",
  appVersion: "0.2.12",
  downloadUrl: MACOS_DMG,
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
    expect(notificationTarget(notification({
      kind: "announcement", actionType: "url", actionUrl: "/install",
    }))).toEqual({ type: "external", url: "/install" });
    // Off-allowlist action URLs never become a navigation target:
    // non-https, third-party hosts and protocol-relative URLs.
    for (const actionUrl of [
      "javascript:alert(1)",
      "https://evil.example.com/news",
      "https://flinkvpn.com.evil.example.com/news",
      "//evil.example.com/news",
    ]) {
      expect(notificationTarget(notification({
        kind: "announcement", actionType: "url", actionUrl,
      }))).toEqual({ type: "none" });
    }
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
      .toBe(WINDOWS_MSI);
    // Entry targets the other platform: the sibling for this device wins.
    expect(resolveNotificationDownloadHref(windowsVersion, both, "macos"))
      .toBe(MACOS_DMG);
    expect(resolveNotificationDownloadHref(macosVersion, both, "windows"))
      .toBe(WINDOWS_MSI);
    // Unknown device: never guess an installer.
    expect(resolveNotificationDownloadHref(windowsVersion, both, null))
      .toBe(PORTAL_OFFICIAL_DOWNLOAD_URL);
    // No downloadUrl for this device: official download area.
    expect(resolveNotificationDownloadHref(
      notification({ kind: "version", actionRef: "windows" }), [], "windows"))
      .toBe(PORTAL_OFFICIAL_DOWNLOAD_URL);
    expect(resolveNotificationDownloadHref(windowsVersion, [windowsVersion], "macos"))
      .toBe(PORTAL_OFFICIAL_DOWNLOAD_URL);
    // A sibling of a different app version is never borrowed.
    const olderMac = { ...macosVersion, appVersion: "0.2.11", actionRef: "macos:0.2.11" };
    expect(resolveNotificationDownloadHref(windowsVersion, [windowsVersion, olderMac], "macos"))
      .toBe(PORTAL_OFFICIAL_DOWNLOAD_URL);
    // Off-allowlist downloadUrls fall back to the official area:
    // third-party hosts, other GitHub repos, non-https.
    for (const downloadUrl of [
      "https://evil.example.com/FlyLink.msi",
      "https://github.com/evil/flylink-desktop/releases/download/v0.2.12/FlyLink.msi",
      "http://github.com/gccltd/flylink-desktop/releases/download/v0.2.12/FlyLink.msi",
    ]) {
      expect(resolveNotificationDownloadHref(
        { ...windowsVersion, downloadUrl }, [], "windows"))
        .toBe(PORTAL_OFFICIAL_DOWNLOAD_URL);
    }
    // Own-domain installers are allowlisted.
    expect(resolveNotificationDownloadHref(
      { ...windowsVersion, downloadUrl: "https://flinkvpn.com/downloads/FlyLink.msi" },
      [], "windows")).toBe("https://flinkvpn.com/downloads/FlyLink.msi");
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
    // The view parameter rides both mark-read bodies so read-all
    // covers the platform=web version entries too.
    expect(JSON.parse(String(calls[2].init.body))).toEqual({ platform: "web" });
    expect(await client.markAllRead({ sessionRef: "cognito_read_only" })).toBe(2);
    expect(calls[3].url).toBe("/api/portal/notifications/read-all");
    expect(JSON.parse(String(calls[3].init.body))).toEqual({ platform: "web" });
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
        .toBe(WINDOWS_MSI);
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

describe("portal notifications gate mapping (Cognito BFF surface)", () => {
  test("reads/writes map to /api/read|write/v1/me/notifications with platform body", async () => {
    const readPaths: string[] = [];
    const writes: Array<{ path: string; body: unknown }> = [];
    const client = createHttpUserPortalClient({
      fetchFn: vi.fn(async () => { throw new Error("bwh_must_not_be_called"); }) as never,
      cognitoLoginEnabled: true,
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch: async (path: string) => {
        readPaths.push(path);
        const body = path === "/api/read/v1/me"
          ? { account: { id: "acct-synth-1", status: "active" } }
          : path.includes("unread-count")
            ? { unreadCount: 2 }
            : { notifications: [windowsVersion], nextCursor: null, unreadCount: 2 };
        return new Response(JSON.stringify(body), {
          status: 200, headers: { "content-type": "application/json" },
        });
      },
      cognitoWriteFetch: async (path: string, _token: string, _key: string, body: unknown) => {
        writes.push({ path, body });
        return new Response(JSON.stringify({ ok: true, unreadCount: 1 }), {
          status: 200, headers: { "content-type": "application/json" },
        });
      },
      cognitoMfaEnabled: async () => false,
    });
    const session = await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw",
      humanVerification: { challengeId: "synthetic", challengeAnswer: "synthetic", honeypot: "" } as never,
    });
    if (session.status !== "authenticated_preview" || !session.sessionRef) {
      throw new Error("expected session");
    }
    const page = await client.notifications.list({ sessionRef: session.sessionRef });
    expect(page.notifications[0].actionRef).toBe("windows:0.2.12");
    expect(await client.notifications.unreadCount({ sessionRef: session.sessionRef })).toBe(2);
    expect(readPaths).toContain(
      "/api/read/v1/me/notifications?limit=20&platform=web");
    expect(readPaths).toContain(
      "/api/read/v1/me/notifications/unread-count?platform=web");
    await client.notifications.markRead({
      sessionRef: session.sessionRef, notificationId: "ntf_ver_win",
    });
    await client.notifications.markAllRead({ sessionRef: session.sessionRef });
    expect(writes).toEqual([
      { path: "/api/write/v1/me/notifications/ntf_ver_win/read", body: { platform: "web" } },
      { path: "/api/write/v1/me/notifications/read-all", body: { platform: "web" } },
    ]);
  });
});

describe("portal notifications page wiring", () => {
  const pageSession = {
    status: "authenticated_preview", transport: "cookie",
    sessionRef: `portalctx_${"a".repeat(64)}`,
    expiresAt: "2027-01-01T00:00:00.000Z", registeredAt: "2026-09-07T00:00:00.000Z",
    userRef: "test_account", displayName: "Test Account", authMode: "password",
    safety: { noAdminApi: true, noPublicAuthActivated: true, noRawPasswordReturned: true },
  } as never;

  function pageClient(notifications: unknown, cognitoMode = true) {
    return {
      ...createLocalUserPortalClient(),
      cognitoMode,
      restoreSession: vi.fn(async () => pageSession),
      logout: vi.fn(async () => {}),
      issueHumanChallenge: vi.fn(async () => ({ challengeId: "challenge_test", prompt: "1 + 2 = ?" })),
      notifications,
    } as never;
  }

  afterEach(() => { window.history.replaceState(null, "", "/"); });

  test("deep link with a client opens the drawer over the dashboard", async () => {
    window.history.replaceState(null, "", "/#portal=notifications");
    const list = vi.fn(async () => ({
      notifications: [windowsVersion], nextCursor: null, unreadCount: 1,
    }));
    const notifications = {
      list,
      unreadCount: vi.fn(async () => 1),
      markRead: vi.fn(async () => 0),
      markAllRead: vi.fn(async () => 0),
    };
    render(<UserPortalPage portalClient={pageClient(notifications)} />);
    const panel = await screen.findByRole("dialog", { name: "消息通知" }, { timeout: 5000 });
    expect(within(panel).getByText("新版本 v0.2.12 已发布")).toBeTruthy();
    expect(list).toHaveBeenCalled();
  });

  test("deep link without a client lands on the dashboard; bell states unavailable", async () => {
    window.history.replaceState(null, "", "/#portal=notifications");
    render(<UserPortalPage portalClient={pageClient(undefined, false)} />);
    const bell = await screen.findByRole("button", { name: "消息通知" }, { timeout: 5000 });
    // No empty drawer from the deep link.
    expect(screen.queryByRole("dialog", { name: "消息通知" })).toBeNull();
    fireEvent.click(bell);
    const panel = await screen.findByRole("dialog", { name: "消息通知" });
    expect(within(panel).getByText("消息通知暂不可用。")).toBeTruthy();
    expect(within(panel).queryByText(/暂无通知/)).toBeNull();
  });

  test("mark-read failure rolls back with its own copy; load-more appends; mark-all clears", async () => {
    const announcement = notification({ id: "ntf_ann" });
    const second = notification({ id: "ntf_ann_2", titleZh: "第二条公告", read: true });
    const list = vi.fn(async (input: { cursor?: string | null }) => input.cursor
      ? { notifications: [second], nextCursor: null, unreadCount: 1 }
      : { notifications: [announcement], nextCursor: "cursor_1", unreadCount: 1 });
    const notifications = {
      list,
      unreadCount: vi.fn(async () => 1),
      markRead: vi.fn(async () => { throw new Error("offline"); }),
      markAllRead: vi.fn(async () => 0),
    };
    render(<UserPortalPage portalClient={pageClient(notifications)} />);
    fireEvent.click(await screen.findByRole("button", { name: "消息通知，1 条未读" }, { timeout: 5000 }));
    const panel = await screen.findByRole("dialog", { name: "消息通知" });
    fireEvent.click(within(panel).getByRole("button", { name: /公告标题/ }));
    // Rollback: the unread dot returns and the mark-specific error
    // shows (not a load failure).
    expect(await within(panel).findByText("已读状态同步失败，请重试。")).toBeTruthy();
    expect(within(panel).queryByText("通知读取失败，请稍后重试。")).toBeNull();
    expect(within(panel).getByLabelText("未读")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "加载更多" }));
    expect(await within(panel).findByText("第二条公告")).toBeTruthy();
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "cursor_1" }));
    fireEvent.click(within(panel).getByRole("button", { name: "全部已读" }));
    await waitFor(() => {
      expect(within(panel).queryByLabelText("未读")).toBeNull();
    });
    expect(notifications.markAllRead).toHaveBeenCalledTimes(1);
  });
});

describe("portal notification hardening", () => {
  test("control-character relative action URLs never navigate off-site", () => {
    for (const actionUrl of [
      "/\t/evil.example.com",
      "/\n/evil.example.com",
      "/\r/evil.example.com",
      "/ /evil.example.com",
      "/\\evil.example.com",
      "https://flinkvpn.com/\t@evil.example.com",
    ]) {
      expect(notificationTarget(notification({
        kind: "announcement", actionType: "url", actionUrl,
      }))).toEqual({ type: "none" });
    }
    // A sibling with no appVersion is never borrowed either.
    const noVersionMac = { ...macosVersion, appVersion: null };
    expect(resolveNotificationDownloadHref(
      { ...windowsVersion, appVersion: null },
      [{ ...windowsVersion, appVersion: null }, noVersionMac], "macos"))
      .toBe(PORTAL_OFFICIAL_DOWNLOAD_URL);
  });

  test("gate rejects multi-key and non-web platform mark bodies", () => {
    const init = (body: unknown) => ({
      method: "POST",
      headers: { "Idempotency-Key": "notifications-1234567890abcdef" },
      body: JSON.stringify(body),
    });
    expect(mapCognitoMoneyWrite(
      "/api/portal/notifications/read-all", init({ platform: "web" })))
      .toMatchObject({ path: "/api/write/v1/me/notifications/read-all", body: { platform: "web" } });
    expect(mapCognitoMoneyWrite(
      "/api/portal/notifications/read-all", init({ platform: "windows" }))).toBeNull();
    expect(mapCognitoMoneyWrite(
      "/api/portal/notifications/read-all", init({ platform: "web", appVersion: "0.2.12" }))).toBeNull();
    expect(mapCognitoMoneyWrite(
      "/api/portal/notifications/ntf_1/read", init({}))).toBeNull();
    expect(mapCognitoMoneyWrite(
      "/api/portal/notifications/ntf_1/read", init({ platform: "web", extra: 1 }))).toBeNull();
    expect(mapCognitoReadPath(
      "/api/portal/notifications", new URLSearchParams("limit=20&platform=windows"))).toBeNull();
    expect(mapCognitoReadPath(
      "/api/portal/notifications/unread-count", new URLSearchParams("platform=web&limit=20"))).toBeNull();
  });

  test("closing drawer reopens on bell click and openSignal resets after consume", async () => {
    const onConsumed = vi.fn();
    const bellProps = {
      locale: "zh" as const, notifications: [], unreadCount: 0,
      onSelect: vi.fn(), onMarkRead: vi.fn(), onMarkAllRead: vi.fn(),
      onOpenSignalConsumed: onConsumed,
    };
    const { rerender } = render(<PortalNotificationBell {...bellProps} openSignal={1} />);
    expect(screen.getByRole("dialog", { name: "消息通知" })).toBeTruthy();
    expect(onConsumed).toHaveBeenCalledTimes(1);
    rerender(<PortalNotificationBell {...bellProps} openSignal={0} />);
    // Close, then re-click during the 200ms slide-out: stays open.
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    fireEvent.click(screen.getByRole("button", { name: "消息通知" }));
    await new Promise((resolve) => { setTimeout(resolve, 260); });
    expect(screen.getByRole("dialog", { name: "消息通知" })).toBeTruthy();
    // A fresh deep-link signal after reset opens again.
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "消息通知" })).toBeNull();
    });
    rerender(<PortalNotificationBell {...bellProps} openSignal={1} />);
    expect(screen.getByRole("dialog", { name: "消息通知" })).toBeTruthy();
    expect(onConsumed).toHaveBeenCalledTimes(2);
  });
});

describe("portal notification center async guards", () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  }

  function renderCenter(client: Record<string, unknown>) {
    render(
      <PortalNotificationCenter
        locale="zh"
        client={client as never}
        sessionRef="cognito_read_only"
        sessionGeneration={0}
        deepLinkActive={false}
        onDeepLinkHandled={vi.fn()}
        onSelect={vi.fn()}
        onSupportUnreadCountChange={vi.fn()}
      />,
    );
  }

  test("a stale list response never overwrites a newer refresh", async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    let listCalls = 0;
    const client = {
      list: vi.fn(() => (++listCalls === 1 ? first.promise : second.promise)),
      unreadCount: vi.fn(async () => 0),
      markRead: vi.fn(async () => 0),
      markAllRead: vi.fn(async () => 0),
    };
    renderCenter(client);
    const bell = await screen.findByRole("button", { name: "消息通知" });
    fireEvent.click(bell);
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "消息通知" })).toBeNull();
    });
    fireEvent.click(bell);
    const panel = screen.getByRole("dialog", { name: "消息通知" });
    // Newer refresh resolves first, stale one after: stale is dropped.
    second.resolve({
      notifications: [notification({ id: "ntf_new", titleZh: "新列表" })],
      nextCursor: null, unreadCount: 1,
    });
    expect(await within(panel).findByText("新列表")).toBeTruthy();
    first.resolve({
      notifications: [notification({ id: "ntf_old", titleZh: "旧列表" })],
      nextCursor: null, unreadCount: 1,
    });
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(within(panel).queryByText("旧列表")).toBeNull();
    expect(within(panel).getByText("新列表")).toBeTruthy();
  });

  test("mark-all rollback keeps entries that arrived during the write", async () => {
    const write = deferred<number>();
    const announcement = notification({ id: "ntf_ann" });
    const arrived = notification({ id: "ntf_arrived", titleZh: "期间到达" });
    let listCalls = 0;
    const client = {
      list: vi.fn(async () => (++listCalls === 1
        ? { notifications: [announcement], nextCursor: null, unreadCount: 1 }
        : { notifications: [announcement, arrived], nextCursor: null, unreadCount: 2 })),
      unreadCount: vi.fn(async () => 2),
      markRead: vi.fn(async () => 0),
      markAllRead: vi.fn(() => write.promise),
    };
    renderCenter(client);
    fireEvent.click(await screen.findByRole("button", { name: "消息通知，2 条未读" }));
    const panel = screen.getByRole("dialog", { name: "消息通知" });
    expect(await within(panel).findByText("公告标题")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "全部已读" }));
    // Refresh during the pending write brings a new unread entry.
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "消息通知" })).toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: /消息通知/ }));
    const panel2 = screen.getByRole("dialog", { name: "消息通知" });
    expect(await within(panel2).findByText("期间到达")).toBeTruthy();
    write.reject(new Error("offline"));
    expect(await within(panel2).findByText("已读状态同步失败，请重试。")).toBeTruthy();
    // Both the flipped entry and the arrived entry are unread; the
    // arrived entry was not clobbered by the rollback.
    expect(within(panel2).getAllByLabelText("未读")).toHaveLength(2);
  });
});
