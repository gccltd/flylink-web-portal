import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, LifeBuoy, ReceiptText, X } from "lucide-react";
import {
  countUnreadNotifications,
  type PortalNotification,
} from "./portal-notifications";

// Topbar bell = message notification center (2026-12-12). It used to be
// an order-management shortcut wearing a bell icon, so clicking it
// landed on the orders table; orders keep their own sidebar/wallet
// entries and the bell now opens this panel. Items are aggregated from
// the support ticket list, paid payment orders, and wallet credit
// entries (see portal-notifications.ts) — no separate backend feed.

type Props = {
  locale: "zh" | "en";
  notifications: readonly PortalNotification[];
  /** True while the support ticket list (one source) is loading. */
  loading?: boolean;
  /** Called when the panel opens so sources can refresh. */
  onOpen?: () => void;
  onSelect: (notification: PortalNotification) => void;
  onMarkAllRead: () => void;
};

function categoryLabel(category: PortalNotification["supportCategory"], zh: boolean): string {
  return {
    subscription: zh ? "订阅申请" : "Subscription",
    client_import: zh ? "客户端导入" : "Client import",
    account_security: zh ? "账号安全" : "Account security",
    other: zh ? "其他问题" : "Other",
  }[category ?? "other"];
}

function notificationTitle(item: PortalNotification, zh: boolean): string {
  if (item.kind === "support") {
    return item.supportStatus === "RESOLVED"
      ? (zh ? "客服工单已解决" : "Support ticket resolved")
      : (zh ? "客服已回复你的工单" : "Support replied to your ticket");
  }
  return zh ? "订单到账" : "Order credited";
}

function notificationDetail(item: PortalNotification, zh: boolean): string {
  if (item.kind === "support") {
    return `${categoryLabel(item.supportCategory, zh)} · ${item.ticketId ?? ""}`;
  }
  return [item.amountLabel, item.orderRef].filter(Boolean).join(" · ");
}

function formatTime(iso: string, zh: boolean): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(date);
}

export function PortalNotificationBell({
  locale,
  notifications,
  loading = false,
  onOpen,
  onSelect,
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
  const unreadCount = countUnreadNotifications(notifications);

  const close = useCallback(() => {
    setPhase((current) => {
      if (current !== "open") return current;
      closeTimerRef.current = window.setTimeout(() => { setPhase("closed"); bellRef.current?.focus(); }, 200);
      return "closing";
    });
  }, []);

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

  const bellLabel = unreadCount > 0
    ? (zh ? `消息通知，${unreadCount} 条未读` : `Notifications, ${unreadCount} unread`)
    : (zh ? "消息通知" : "Notifications");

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
          else if (phase === "closed") {
            onOpen?.();
            setPhase("open");
          }
        }}
      >
        <Bell aria-hidden="true" />
        {unreadCount > 0 ? (
          <span className="portal-v2-notification-badge" data-unread-badge={unreadCount} aria-hidden="true">
            {unreadCount > 99 ? "99+" : unreadCount}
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
              {unreadCount > 0 ? (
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
          {notifications.length === 0 ? (
            <p className="portal-v2-notification-empty">
              {loading
                ? (zh ? "正在读取通知…" : "Loading notifications…")
                : (zh
                  ? "暂无通知。客服回复和订单到账会显示在这里。"
                  : "No notifications yet. Support replies and order credits will appear here.")}
            </p>
          ) : (
            <ul className="portal-v2-notification-list">
              {notifications.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={["portal-v2-notification-item", item.unread && "unread"].filter(Boolean).join(" ")}
                    onClick={() => {
                      close();
                      onSelect(item);
                    }}
                  >
                    <span className="portal-v2-notification-item-icon" aria-hidden="true">
                      {item.kind === "support" ? <LifeBuoy /> : <ReceiptText />}
                    </span>
                    <span className="portal-v2-notification-item-body">
                      <span className="portal-v2-notification-item-title">
                        {notificationTitle(item, zh)}
                        {item.unread ? (
                          <span className="portal-v2-notification-item-dot" aria-label={zh ? "未读" : "Unread"} />
                        ) : null}
                      </span>
                      <small>{notificationDetail(item, zh)}</small>
                      <small>{formatTime(item.occurredAt, zh)}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="portal-v2-notification-source">
            {zh
              ? "通知来自客服工单与订单/钱包流水，无单独的消息服务。"
              : "Notifications come from support tickets and order/wallet activity."}
          </p>
        </div>
        </>,
        document.body,
      ) : null}
    </div>
  );
}
