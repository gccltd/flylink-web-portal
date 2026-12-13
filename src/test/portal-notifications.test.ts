import { describe, expect, test } from "vitest";
import {
  buildPortalNotifications,
  countUnreadNotifications,
  markNotificationsSeen,
  readNotificationSeenMap,
  writeNotificationSeenMap,
} from "../features/user-portal/notifications/portal-notifications";
import type { PortalSupportTicket } from "../features/user-portal/support/support-client";
import type { PortalPaymentOrder } from "../features/user-portal/user-portal-types";
import type { PortalWalletLedgerEntry } from "../features/user-portal/wallet/api-contract";

function ticket(overrides: Partial<PortalSupportTicket>): PortalSupportTicket {
  return {
    id: "supt_abc123_def456",
    category: "client_import",
    clientTarget: "clash",
    status: "WAITING_USER",
    assigned: true,
    messageLength: 12,
    submittedAt: "2026-12-12T00:00:00.000Z",
    updatedAt: "2026-12-12T01:00:00.000Z",
    lastMessageAt: "2026-12-12T01:00:00.000Z",
    subscriptionRequestRef: null,
    title: null,
    platform: null,
    urgency: "general",
    contactEmail: null,
    relatedOrderId: null,
    relatedOrderKind: null,
    relatedOrder: null,
    ...overrides,
  };
}

function paidOrder(overrides: Partial<PortalPaymentOrder>): PortalPaymentOrder {
  return {
    amountMinor: 2900,
    createdAt: "2026-12-11T00:00:00.000Z",
    currency: "CNY",
    orderRef: "ord_paid_1",
    paidAt: "2026-12-11T00:05:00.000Z",
    planId: "monthly",
    status: "paid_access_delivered",
    safety: { noRawMerchantKey: true, noRawProviderPayload: true },
    ...overrides,
  } as PortalPaymentOrder;
}

function credit(overrides: Record<string, unknown>): PortalWalletLedgerEntry {
  return {
    entryRef: "led_credit_1",
    category: "credit",
    coinType: "paid_coins",
    amountUnits: 500,
    availableDeltaUnits: null,
    pendingDeltaUnits: null,
    heldDeltaUnits: null,
    totalDeltaUnits: 500,
    relatedOrderRef: null,
    occurredAt: "2026-12-11T00:06:00.000Z",
    ...overrides,
  } as PortalWalletLedgerEntry;
}

describe("portal notification aggregation", () => {
  test("aggregates support replies and order credits, newest first", () => {
    const items = buildPortalNotifications({
      supportTickets: [
        ticket({}),
        ticket({ id: "supt_abc123_zzz999", status: "OPEN" }),
        ticket({
          id: "supt_abc123_aaa111", status: "RESOLVED",
          lastMessageAt: "2026-12-10T00:00:00.000Z",
          updatedAt: "2026-12-10T00:00:00.000Z",
        }),
      ],
      paymentOrders: [
        paidOrder({}),
        paidOrder({ orderRef: "ord_pending_1", status: "pending_payment", paidAt: undefined }),
      ],
      ledgerEntries: [credit({})],
      seen: {},
    });
    expect(items.map((item) => item.id)).toEqual([
      "support:supt_abc123_def456",
      "credit:led_credit_1",
      "order:ord_paid_1",
      "support:supt_abc123_aaa111",
    ]);
    expect(items[2].amountLabel).toBe("CNY 29.00");
    expect(items[1].amountLabel).toBe("+500 币");
    expect(countUnreadNotifications(items)).toBe(4);
  });

  test("a ledger credit for an already-listed paid order is not duplicated", () => {
    const items = buildPortalNotifications({
      supportTickets: [],
      paymentOrders: [paidOrder({})],
      ledgerEntries: [credit({ relatedOrderRef: "ord_paid_1" })],
      seen: {},
    });
    expect(items.map((item) => item.id)).toEqual(["order:ord_paid_1"]);
  });

  test("seen state clears unread until the event recurs later", () => {
    const base = {
      supportTickets: [ticket({})],
      paymentOrders: [],
      ledgerEntries: [],
    };
    const first = buildPortalNotifications({ ...base, seen: {} });
    expect(first[0].unread).toBe(true);
    const seen = markNotificationsSeen({}, first);
    expect(buildPortalNotifications({ ...base, seen })[0].unread).toBe(false);
    // Agent replies again later: same ticket, newer event time.
    const recurred = buildPortalNotifications({
      ...base,
      supportTickets: [ticket({
        lastMessageAt: "2026-12-12T03:00:00.000Z",
        updatedAt: "2026-12-12T03:00:00.000Z",
      })],
      seen,
    });
    expect(recurred[0].unread).toBe(true);
  });

  test("seen map round-trips through storage and ignores garbage", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    };
    writeNotificationSeenMap(storage, { "support:x": "2026-12-12T01:00:00.000Z" });
    expect(readNotificationSeenMap(storage)).toEqual({
      "support:x": "2026-12-12T01:00:00.000Z",
    });
    store.set("portal-notification-seen-v1", "{not json");
    expect(readNotificationSeenMap(storage)).toEqual({});
    store.set("portal-notification-seen-v1", JSON.stringify({ a: "junk", b: 3 }));
    expect(readNotificationSeenMap(storage)).toEqual({});
  });
});
