import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, Download, LifeBuoy, Megaphone, ReceiptText, WalletCards, X } from "lucide-react";
import {
  detectNotificationDevicePlatform,
  isVersionNotification,
  notificationBody,
  notificationTarget,
  notificationTitle,
  resolveNotificationDownloadHref,
  type PortalNotification,
  type PortalNotificationDevicePlatform,
} from "./portal-notifications";

// Topbar bell = server-backed message notification center
// (2026-12-28). The list, unread count and read state all come from
// the backend feed (see portal-notifications.ts); version entries
// render a blue outline pill download button for the visiting
// device's desktop installer.

type Props = {
  locale: "zh" | "en";
  notifications: readonly PortalNotification[];
  /** Server unread count; null until the first successful read, in
   *  which case no badge is shown rather than a guessed number. A
   *  failed refresh keeps the last known count. */
  unreadCount: number | null;
  loading?: boolean;
  /** Last list/count read failed; the drawer says so and keeps the
   *  previously loaded entries instead of claiming an empty feed. */
  loadError?: boolean;
  /** A mark-read write failed (distinct from a load failure). */
  markError?: boolean;
  /** No notification client on this surface (non-Cognito): the
   *  drawer states unavailability instead of a fake empty feed. */
  unavailable?: boolean;
  hasMore?: boolean;
  /** Increment to open the drawer from outside (deep link). */
  openSignal?: number;
  /** Called once an openSignal has been consumed so the owner can
   *  reset it to 0. */
  onOpenSignalConsumed?: () => void;
  /** Visiting-device platform override (tests); defaults to the UA. */
  devicePlatform?: PortalNotificationDevicePlatform;
  /** Called when the panel opens so the list can refresh. */
  onOpen?: () => void;
  onLoadMore?: () => void;
  /** Navigating entries (support/orders/wallet/external): the drawer
   *  closes and the page marks the entry read + navigates. */
  onSelect: (notification: PortalNotification) => void;
  /** In-place entries (announcements, version download): mark read
   *  without closing the drawer. */
  onMarkRead: (notification: PortalNotification) => void;
  onMarkAllRead: () => void;
};

function itemIcon(item: PortalNotification) {
  if (isVersionNotification(item)) return <Download />;
  const target = notificationTarget(item);
  if (target.type === "support") return <LifeBuoy />;
  if (target.type === "wallet") return <WalletCards />;
  if (target.type === "orders") return <ReceiptText />;
  return <Megaphone />;
}

function formatTime(createdAtMs: number, zh: boolean): string {
  const date = new Date(createdAtMs);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(date);
}

export function PortalNotificationBell({
  locale,
  notifications,
  unreadCount,
  loading = false,
  loadError = false,
  markError = false,
  unavailable = false,
  hasMore = false,
  openSignal = 0,
  onOpenSignalConsumed,
  devicePlatform,
  onOpen,
  onLoadMore,
  onSelect,
  onMarkRead,
  onMarkAllRead,
}: Props) {
  const zh = locale === "zh";
  // Right-side message drawer over a translucent backdrop (2026-12-14):
  // the page underneath greys through rgba(25,40,65,0.10), the drawer
  // itself stays pure white. "closing" keeps it mounted for the 200ms
  // slide-out so open/close are symmetric.
  const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed");
  const open = phase === "open";
  const bellRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const resolvedDevicePlatform = devicePlatform !== undefined
    ? devicePlatform
    : detectNotificationDevicePlatform(
      typeof navigator === "undefined" ? null : navigator.userAgent);

  const close = useCallback(() => {
    setPhase((current) => {
      if (current !== "open") return current;
      closeTimerRef.current = window.setTimeout(() => { setPhase("closed"); bellRef.current?.focus(); }, 200);
      return "closing";
    });
  }, []);

  const openDrawer = useCallback(() => {
    // A pending slide-out must not close a drawer that was just
    // reopened (deep link / fast bell re-click during closing).
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    onOpen?.();
    setPhase("open");
  }, [onOpen]);

  // Deep link (#portal=notifications): the page bumps openSignal once
  // a session exists; opening goes through the same refresh as a bell
  // click.
  const seenOpenSignalRef = useRef(0);
  useEffect(() => {
    if (openSignal === 0) {
      seenOpenSignalRef.current = 0;
      return;
    }
    if (openSignal !== seenOpenSignalRef.current) {
      seenOpenSignalRef.current = openSignal;
      openDrawer();
      onOpenSignalConsumed?.();
    }
  }, [openSignal, openDrawer, onOpenSignalConsumed]);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    if (phase === "closed") return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("keydown", onKeyDown);
    // Lock the underlying scrollers (shell main column + body) and
    // restore their exact prior values on close/unmount.
    const main = document.querySelector<HTMLElement>(".portal-v2-main");
    const prevMainOverflow = main?.style.overflowY ?? "";
    const prevBodyOverflow = document.body.style.overflow;
    if (main) main.style.overflowY = "hidden";
    document.body.style.overflow = "hidden";
    if (phase === "open") closeRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (main) main.style.overflowY = prevMainOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [phase, close]);

  const badgeCount = unreadCount !== null && unreadCount > 0 ? unreadCount : null;
  const bellLabel = badgeCount !== null
    ? (zh ? `消息通知，${badgeCount} 条未读` : `Notifications, ${badgeCount} unread`)
    : (zh ? "消息通知" : "Notifications");

  function renderItemBody(item: PortalNotification) {
    const body = notificationBody(item, zh);
    return (
      <>
        <span className="portal-v2-notification-item-icon" aria-hidden="true">
          {itemIcon(item)}
        </span>
        <span className="portal-v2-notification-item-body">
          <span className="portal-v2-notification-item-title">
            {notificationTitle(item, zh)}
            {!item.read ? (
              <span className="portal-v2-notification-item-dot" aria-label={zh ? "未读" : "Unread"} />
            ) : null}
          </span>
          {body ? <small>{body}</small> : null}
          <small>{formatTime(item.createdAtMs, zh)}</small>
        </span>
      </>
    );
  }

  return (
    <div className="portal-v2-notification">
      <button
        ref={bellRef}
        type="button"
        className={["portal-v2-topbar-icon-button", "portal-v2-notification-button", open && "active"].filter(Boolean).join(" ")}
        aria-label={bellLabel}
        title={zh ? "消息通知" : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (open) close();
          // Reopen mid-slide-out too: openDrawer cancels the pending
          // close timer instead of letting it unmount the drawer.
          else openDrawer();
        }}
      >
        <Bell aria-hidden="true" />
        {badgeCount !== null ? (
          <span className="portal-v2-notification-badge" data-unread-badge={badgeCount} aria-hidden="true">
            {badgeCount > 99 ? "99+" : badgeCount}
          </span>
        ) : null}
      </button>
      {phase !== "closed" ? createPortal(
        <>
        <button
          type="button"
          className="portal-v2-notification-backdrop"
          data-state={phase}
          aria-hidden="true"
          tabIndex={-1}
          onClick={close}
        />
        <div
          className="portal-v2-notification-panel portal-v2-notification-drawer"
          data-state={phase}
          role="dialog"
          aria-modal="true"
          aria-label={zh ? "消息通知" : "Notifications"}
        >
          <div className="portal-v2-notification-panel-head">
            <strong>{zh ? "消息通知" : "Notifications"}</strong>
            <span className="portal-v2-notification-head-actions">
              {badgeCount !== null ? (
                <button
                  type="button"
                  className="portal-v2-notification-mark-read"
                  onClick={onMarkAllRead}
                >
                  {zh ? "全部已读" : "Mark all read"}
                </button>
              ) : null}
              <button
                ref={closeRef}
                type="button"
                className="portal-v2-notification-close"
                aria-label={zh ? "关闭" : "Close"}
                onClick={close}
              >
                <X aria-hidden="true" />
              </button>
            </span>
          </div>
          {unavailable ? (
            <p className="portal-v2-notification-empty" role="status">
              {zh
                ? "消息通知暂不可用。"
                : "Notifications are unavailable right now."}
            </p>
          ) : loadError ? (
            <p className="portal-v2-notification-empty" role="status">
              {zh
                ? "通知读取失败，请稍后重试。"
                : "Couldn't load notifications. Please try again later."}
            </p>
          ) : null}
          {markError ? (
            <p className="portal-v2-notification-empty" role="status">
              {zh
                ? "已读状态同步失败，请重试。"
                : "Couldn't sync the read state. Please try again."}
            </p>
          ) : null}
          {notifications.length === 0 ? (
            loadError || unavailable ? null : (
              <p className="portal-v2-notification-empty">
                {loading
                  ? (zh ? "正在读取通知…" : "Loading notifications…")
                  : (zh
                    ? "暂无通知。客服回复、订单动态和版本更新会显示在这里。"
                    : "No notifications yet. Support replies, order updates and new versions will appear here.")}
              </p>
            )
          ) : (
            <ul className="portal-v2-notification-list">
              {notifications.map((item) => {
                if (isVersionNotification(item)) {
                  // Container + independent download pill: never a
                  // button inside a button. Tapping the entry marks
                  // it read in place; the pill is the download.
                  return (
                    <li key={item.id}>
                      <div
                        className={["portal-v2-notification-item", "portal-v2-notification-item--version", !item.read && "unread"].filter(Boolean).join(" ")}
                      >
                        <button
                          type="button"
                          className="portal-v2-notification-item-main"
                          onClick={() => onMarkRead(item)}
                        >
                          {renderItemBody(item)}
                        </button>
                        <a
                          className="portal-v2-notification-download"
                          href={resolveNotificationDownloadHref(item, notifications, resolvedDevicePlatform)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => onMarkRead(item)}
                        >
                          <Download aria-hidden="true" />
                          {zh ? "下载更新" : "Download update"}
                        </a>
                      </div>
                    </li>
                  );
                }
                const target = notificationTarget(item);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={["portal-v2-notification-item", !item.read && "unread"].filter(Boolean).join(" ")}
                      onClick={() => {
                        if (target.type === "none") {
                          // Announcement: expand in place (body is
                          // already shown) and mark read.
                          onMarkRead(item);
                          return;
                        }
                        close();
                        onSelect(item);
                      }}
                    >
                      {renderItemBody(item)}
                    </button>
                  </li>
                );
              })}
              {hasMore ? (
                <li>
                  <button
                    type="button"
                    className="portal-v2-notification-load-more"
                    disabled={loading}
                    onClick={onLoadMore}
                  >
                    {loading
                      ? (zh ? "正在读取…" : "Loading…")
                      : (zh ? "加载更多" : "Load more")}
                  </button>
                </li>
              ) : null}
            </ul>
          )}
        </div>
        </>,
        document.body,
      ) : null}
    </div>
  );
}
