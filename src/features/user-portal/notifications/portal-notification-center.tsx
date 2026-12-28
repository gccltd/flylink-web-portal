import { useCallback, useEffect, useRef, useState } from "react";
import { PortalNotificationBell } from "./portal-notification-bell";
import type { PortalNotificationsClient } from "./notifications-client";
import type { PortalNotification } from "./portal-notifications";

// Server-backed notification center state (2026-12-28), living in
// the lazy topbar chunk so the feed logic stays out of the
// first-screen entry JS (P1-01 budget). The list, unread count and
// read state come from the backend (platform=web, so windows/macos
// version entries ride along for the download pill); nothing is
// aggregated or stored locally. A failed read keeps the last known
// list/count (badge stays hidden until the first successful read)
// instead of inventing an empty or unread feed. Every async
// completion is guarded by the session generation + a request
// sequence so a late response from a previous session (or an older
// refresh) can never overwrite the current account's feed.

type Props = {
  locale: "zh" | "en";
  client: PortalNotificationsClient | null;
  sessionRef: string | null;
  sessionGeneration: number;
  /** #portal=notifications deep link is active with a session. */
  deepLinkActive: boolean;
  onDeepLinkHandled: () => void;
  onSelect: (notification: PortalNotification) => void;
  /** Support-entry unread count for the floating robot badge. */
  onSupportUnreadCountChange: (count: number) => void;
};

export function PortalNotificationCenter({
  locale,
  client,
  sessionRef,
  sessionGeneration,
  deepLinkActive,
  onDeepLinkHandled,
  onSelect,
  onSupportUnreadCountChange,
}: Props) {
  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [markError, setMarkError] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [openSignal, setOpenSignal] = useState(0);
  const generationRef = useRef(sessionGeneration);
  generationRef.current = sessionGeneration;
  const listSeqRef = useRef(0);
  const notificationsRef = useRef<PortalNotification[]>([]);
  notificationsRef.current = notifications;

  useEffect(() => {
    onSupportUnreadCountChange(notifications.filter(
      (item) => !item.read && (/support|ticket/iu.test(item.kind)
        || /^supt_[a-z0-9]+_[a-z0-9]{6}$/u.test(item.actionRef ?? ""))).length);
  }, [notifications, onSupportUnreadCountChange]);

  const refresh = useCallback(async (cursor?: string | null) => {
    if (!client || !sessionRef) return;
    const generation = generationRef.current;
    const seq = ++listSeqRef.current;
    const isCurrent = () => generation === generationRef.current
      && seq === listSeqRef.current;
    setLoading(true);
    try {
      const page = await client.list({ sessionRef, cursor: cursor ?? null });
      if (!isCurrent()) return;
      setNotifications((current) => {
        if (!cursor) return page.notifications;
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.notifications.filter((item) => !seen.has(item.id))];
      });
      setNextCursor(page.nextCursor);
      setUnreadCount(page.unreadCount);
      setLoadError(false);
    } catch {
      if (isCurrent()) setLoadError(true);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [client, sessionRef]);

  // Badge first: the unread-count read is cheap and runs on session
  // restore; the full list loads when the drawer opens.
  useEffect(() => {
    if (!client || !sessionRef) {
      setNotifications([]);
      setUnreadCount(null);
      setNextCursor(null);
      setLoadError(false);
      setMarkError(false);
      return;
    }
    const generation = sessionGeneration;
    let cancelled = false;
    void client.unreadCount({ sessionRef })
      .then((count) => {
        if (!cancelled && generation === generationRef.current) {
          setUnreadCount(count);
        }
      })
      .catch(() => { /* keep last known count / hidden badge */ });
    return () => { cancelled = true; };
  }, [client, sessionRef, sessionGeneration]);

  const markRead = useCallback((notification: PortalNotification) => {
    if (notification.read || !client || !sessionRef) return;
    const generation = generationRef.current;
    const isCurrent = () => generation === generationRef.current;
    // Optimistic: flip locally, then take the server's count. On
    // failure restore the entry and count so read state is never
    // shown as something the server did not confirm. The count
    // restore is functional (+1 on the then-current count), so a
    // refresh that landed meanwhile is not clobbered either.
    setNotifications((current) => current.map((item) =>
      item.id === notification.id ? { ...item, read: true } : item));
    setUnreadCount((count) => count === null ? count : Math.max(0, count - 1));
    void client.markRead({ sessionRef, notificationId: notification.id })
      .then((count) => {
        if (!isCurrent()) return;
        setUnreadCount(count);
        setMarkError(false);
      })
      .catch(() => {
        if (!isCurrent()) return;
        setNotifications((current) => current.map((item) =>
          item.id === notification.id ? { ...item, read: false } : item));
        setMarkError(true);
        // Re-read the server count instead of +1: a refresh that
        // landed during the optimistic flip already carries server
        // truth, and +1 on top of it would double-count this entry.
        void client.unreadCount({ sessionRef })
          .then((count) => { if (isCurrent()) setUnreadCount(count); })
          .catch(() => {
            if (isCurrent()) {
              setUnreadCount((count) => count === null ? count : count + 1);
            }
          });
      });
  }, [client, sessionRef]);

  const markAllRead = useCallback(() => {
    if (!client || !sessionRef) return;
    const generation = generationRef.current;
    const isCurrent = () => generation === generationRef.current;
    const previouslyUnread = new Set(
      notificationsRef.current.filter((item) => !item.read).map((item) => item.id));
    setNotifications((current) => current.map((item) => ({ ...item, read: true })));
    setUnreadCount(0);
    void client.markAllRead({ sessionRef })
      .then((count) => {
        if (!isCurrent()) return;
        setUnreadCount(count);
        setMarkError(false);
      })
      .catch(() => {
        if (!isCurrent()) return;
        // Functional rollback: only the entries this call flipped
        // (and that are still shown read) go back to unread, so a
        // refresh that landed meanwhile is not clobbered.
        const restored = notificationsRef.current
          .filter((item) => previouslyUnread.has(item.id) && item.read).length;
        setNotifications((current) => current.map((item) =>
          previouslyUnread.has(item.id) && item.read
            ? { ...item, read: false }
            : item));
        setMarkError(true);
        void client.unreadCount({ sessionRef })
          .then((count) => { if (isCurrent()) setUnreadCount(count); })
          .catch(() => {
            if (isCurrent()) {
              setUnreadCount((count) => count === null ? count : count + restored);
            }
          });
      });
  }, [client, sessionRef]);

  // Deep link: land on the dashboard with the drawer open. Without
  // a client (non-Cognito) it just lands on the dashboard instead of
  // opening an empty drawer. Signed out, the page keeps the hash
  // intent and this fires right after sign-in.
  useEffect(() => {
    if (!deepLinkActive) return;
    if (client) setOpenSignal((signal) => signal + 1);
    onDeepLinkHandled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkActive, client]);

  const select = useCallback((notification: PortalNotification) => {
    markRead(notification);
    onSelect(notification);
  }, [markRead, onSelect]);

  return (
    <PortalNotificationBell
      locale={locale}
      notifications={notifications}
      unreadCount={unreadCount}
      loading={loading}
      loadError={loadError}
      markError={markError}
      unavailable={!client}
      hasMore={nextCursor !== null}
      openSignal={openSignal}
      onOpenSignalConsumed={() => setOpenSignal(0)}
      onOpen={() => { void refresh(); }}
      onLoadMore={() => { void refresh(nextCursor); }}
      onSelect={select}
      onMarkRead={markRead}
      onMarkAllRead={markAllRead}
    />
  );
}
