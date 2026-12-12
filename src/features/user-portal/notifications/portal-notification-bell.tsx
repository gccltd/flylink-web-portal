import { useEffect, useRef, useState } from "react";
import { Bell, LifeBuoy, ReceiptText } from "lucide-react";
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
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const unreadCount = countUnreadNotifications(notifications);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open ]);

  const bellLabel = unreadCount > 0
    ? (zh ? `消息通知，${unreadCount} 条未读` : `Notifications, ${unreadCount} unread`)
    : (zh ? "消息通知" : "Notifications");

  return (
    <div className="portal-v2-notification" ref={rootRef}>
      <button
        type="button"
        className={["portal-v2-topbar-icon-button", "portal-v2-notification-button", open && "active"].filter(Boolean).join(" ")}
        aria-label={bellLabel}
        title={zh ? "消息通知" : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
      >
        <Bell aria-hidden="true" />
        {unreadCount > 0 ? (
          <span className="portal-v2-notification-badge" data-unread-badge={unreadCount} aria-hidden="true">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          className="portal-v2-notification-panel"
          role="dialog"
          aria-label={zh ? "消息通知" : "Notifications"}
        >
          <div className="portal-v2-notification-panel-head">
            <strong>{zh ? "消息通知" : "Notifications"}</strong>
            {unreadCount > 0 ? (
              <button
                type="button"
                className="portal-v2-notification-mark-read"
                onClick={onMarkAllRead}
              >
                {zh ? "全部已读" : "Mark all read"}
              </button>
            ) : null}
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
                      setOpen(false);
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
      ) : null}
    </div>
  );
}
