import type { PortalSupportTicket } from "../support/support-client";
import type { PortalPaymentOrder } from "../user-portal-types";
import type { PortalWalletLedgerEntry } from "../wallet/api-contract";

// Message notification center (2026-12-12). There is no backend
// notification feed, so the bell aggregates events that already exist
// on real user surfaces — nothing is invented:
//   * support tickets whose latest state needs the user
//     (WAITING_USER = agent replied, RESOLVED = agent resolved it),
//     from the Support ticket list (portalClient.support.list);
//   * paid payment orders (status paid_*), from the orders already
//     loaded for the orders view;
//   * wallet ledger "credit" entries (coins credited / 到账), from the
//     wallet read model. A credit whose relatedOrderRef matches a paid
//     payment order is the same event and is not listed twice.
// Read state has no backend either: it is kept per browser in
// localStorage as notification id -> event time last seen. An event is
// unread when it was never marked seen, or when it recurred after the
// seen time (e.g. a ticket the agent replied to again).

export type PortalNotificationKind = "support" | "order";

export type PortalNotification = {
  /** Stable across reloads: kind + source id. */
  id: string;
  kind: PortalNotificationKind;
  /** Support ticket id (kind === "support"). */
  ticketId: string | null;
  /** Payment order / ledger related order ref (kind === "order"). */
  orderRef: string | null;
  /** Support status at aggregation time (kind === "support"). */
  supportStatus: PortalSupportTicket["status"] | null;
  /** Support category (kind === "support"). */
  supportCategory: PortalSupportTicket["category"] | null;
  /** Human amount for order events, e.g. "CNY 29.00" or "+500 币". */
  amountLabel: string | null;
  occurredAt: string;
  unread: boolean;
};

export type PortalNotificationSeenMap = Record<string, string>;

export const PORTAL_NOTIFICATION_SEEN_STORAGE_KEY = "portal-notification-seen-v1";
export const PORTAL_NOTIFICATION_LIMIT = 20;

const PAID_ORDER_STATUS = /^paid_/u;

function validTime(value: string | null | undefined): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

export function buildPortalNotifications(input: {
  supportTickets: readonly PortalSupportTicket[];
  paymentOrders: readonly PortalPaymentOrder[];
  ledgerEntries: readonly PortalWalletLedgerEntry[];
  seen: PortalNotificationSeenMap;
  limit?: number;
}): PortalNotification[] {
  const events: Array<Omit<PortalNotification, "unread">> = [];

  for (const ticket of input.supportTickets) {
    if (ticket.status !== "WAITING_USER" && ticket.status !== "RESOLVED") continue;
    const occurredAt = validTime(ticket.lastMessageAt) ? ticket.lastMessageAt : ticket.updatedAt;
    if (!validTime(occurredAt)) continue;
    events.push({
      id: `support:${ticket.id}`,
      kind: "support",
      ticketId: ticket.id,
      orderRef: null,
      supportStatus: ticket.status,
      supportCategory: ticket.category,
      amountLabel: null,
      occurredAt,
    });
  }

  const paidOrderRefs = new Set<string>();
  for (const order of input.paymentOrders) {
    if (!PAID_ORDER_STATUS.test(order.status)) continue;
    const occurredAt = validTime(order.paidAt) ? order.paidAt : order.createdAt;
    if (!validTime(occurredAt)) continue;
    paidOrderRefs.add(order.orderRef);
    const amount = Number.isFinite(order.amountMinor) ? order.amountMinor / 100 : null;
    events.push({
      id: `order:${order.orderRef}`,
      kind: "order",
      ticketId: null,
      orderRef: order.orderRef,
      supportStatus: null,
      supportCategory: null,
      amountLabel: amount === null ? null : `${order.currency} ${amount.toFixed(2)}`,
      occurredAt,
    });
  }

  for (const entry of input.ledgerEntries) {
    if (entry.category !== "credit") continue;
    if (!validTime(entry.occurredAt)) continue;
    // Same 到账 event as a paid payment order already listed above.
    if (entry.relatedOrderRef && paidOrderRefs.has(entry.relatedOrderRef)) continue;
    events.push({
      id: `credit:${entry.entryRef}`,
      kind: "order",
      ticketId: null,
      orderRef: entry.relatedOrderRef,
      supportStatus: null,
      supportCategory: null,
      amountLabel: `+${entry.amountUnits} 币`,
      occurredAt: entry.occurredAt,
    });
  }

  return events
    .sort((left, right) =>
      right.occurredAt.localeCompare(left.occurredAt) || left.id.localeCompare(right.id))
    .slice(0, input.limit ?? PORTAL_NOTIFICATION_LIMIT)
    .map((event) => {
      const seenAt = input.seen[event.id];
      return { ...event, unread: !validTime(seenAt) || event.occurredAt > seenAt };
    });
}

export function countUnreadNotifications(
  notifications: readonly PortalNotification[],
): number {
  return notifications.filter((item) => item.unread).length;
}

/** Mark the given notifications seen at their event time. */
export function markNotificationsSeen(
  seen: PortalNotificationSeenMap,
  notifications: readonly PortalNotification[],
): PortalNotificationSeenMap {
  const next = { ...seen };
  for (const item of notifications) {
    if (!validTime(next[item.id]) || item.occurredAt > next[item.id]) {
      next[item.id] = item.occurredAt;
    }
  }
  return next;
}

export function readNotificationSeenMap(
  storage: Pick<Storage, "getItem"> | null | undefined,
): PortalNotificationSeenMap {
  try {
    const raw = storage?.getItem(PORTAL_NOTIFICATION_SEEN_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const seen: PortalNotificationSeenMap = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && validTime(value)) seen[key] = value;
    }
    return seen;
  } catch {
    return {};
  }
}

export function writeNotificationSeenMap(
  storage: Pick<Storage, "setItem"> | null | undefined,
  seen: PortalNotificationSeenMap,
): void {
  try {
    storage?.setItem(PORTAL_NOTIFICATION_SEEN_STORAGE_KEY, JSON.stringify(seen));
  } catch {
    // Read state is a convenience; a full/blocked storage must not break
    // the notification panel itself.
  }
}
