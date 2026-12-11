// Load-state audit, Phase 2 track A.
//
// Orders panel (src/features/user-portal/orders/portal-orders-panel.tsx):
// the orders view (#portal=orders). Own load-state machine per source —
// list loading / ready / empty / unavailable / error, retry via
// listRetryRequest, duplicate-orderRef guard, cursor load-more guard,
// recharge list as a second parallel source with its own failure note.
// The commerce/recharge *clients* are mocked here; their own wire
// behaviour is covered in load-commerce-client.test.ts.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, test, vi } from "vitest";

import { PortalOrdersPanel, type PortalOrdersLedgerSource } from "../../src/features/user-portal/orders/portal-orders-panel";
import { PortalCoinCommerceClientError } from "../../src/features/user-portal/commerce";
import type { PortalCoinCommerceClient, PortalCoinOrder } from "../../src/features/user-portal/commerce";
import type { PortalRechargeClient } from "../../src/features/user-portal/recharge";
import type { PortalWalletLedgerEntry } from "../../src/features/user-portal/wallet/api-contract";

const ORDER: PortalCoinOrder = {
  orderRef: "order_consumption_001",
  offer: {
    offerRef: "offer_monthly_50gb",
    offerVersionRef: "offerversion_monthly_50gb_1",
    category: "plan",
    title: { zh: "月付 50 GB", en: "Monthly 50 GB" },
    summary: { zh: "每月 50 GB", en: "50 GB each month" },
    importantNotices: { zh: ["购买后自动交付"], en: ["Delivered automatically after purchase"] },
    baseCoinUnits: 20,
    referencePrice: { currency: "CNY", amountMinor: 2_000 },
    acceptedCoinTypes: ["paid_coins"],
    delivery: {
      kind: "subscription_plan",
      durationDays: 30,
      monthlyTrafficGb: 50,
      trafficGb: null,
      neverExpires: false,
      discountBasisPoints: 500
    }
  },
  amountUnits: 20,
  allocation: [{ coinType: "paid_coins", amountUnits: 20 }],
  paymentStatus: "captured",
  cancelUntil: "2026-07-27T12:30:00.000Z",
  fulfillment: { status: "delivered", safeCode: null },
  createdAt: "2026-07-27T12:00:00.000Z",
  updatedAt: "2026-07-27T12:01:00.000Z"
};

const OLDER_ORDER: PortalCoinOrder = {
  ...ORDER,
  orderRef: "order_consumption_000",
  createdAt: "2026-07-27T11:00:00.000Z",
  updatedAt: "2026-07-27T11:01:00.000Z"
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function commerceClient(listOrdersImpl: (...args: never[]) => unknown) {
  return {
    listOrders: vi.fn(listOrdersImpl),
    getOrder: vi.fn(async () => ORDER),
    getDataPackDelivery: vi.fn()
  } as unknown as PortalCoinCommerceClient;
}

function rechargeClient(listOrdersImpl: (...args: never[]) => unknown) {
  return { listOrders: vi.fn(listOrdersImpl) } as unknown as PortalRechargeClient;
}

function renderPanel(props: {
  commerceClient: PortalCoinCommerceClient;
  rechargeClient?: PortalRechargeClient | null;
  ledger?: PortalOrdersLedgerSource;
  onSessionInvalid?: () => void;
}) {
  return render(
    <PortalOrdersPanel
      locale="zh"
      commerceClient={props.commerceClient}
      rechargeClient={props.rechargeClient ?? null}
      ledger={props.ledger}
      sessionRef="session_alpha"
      sessionGeneration={1}
      onSessionInvalid={props.onSessionInvalid ?? vi.fn()}
    />
  );
}

const LEDGER_ENTRY: PortalWalletLedgerEntry = {
  entryRef: "entry_credit_001",
  category: "credit",
  coinType: "paid_coins",
  amountUnits: 40,
  availableDeltaUnits: null,
  pendingDeltaUnits: null,
  heldDeltaUnits: null,
  totalDeltaUnits: 40,
  relatedOrderRef: null,
  occurredAt: "2026-07-27T12:00:00.000Z"
};

function ledgerSource(overrides: Partial<PortalOrdersLedgerSource> = {}): PortalOrdersLedgerSource {
  return {
    state: { phase: "ready", value: [LEDGER_ENTRY] },
    nextCursor: null,
    loadingMore: false,
    loadMoreError: null,
    autoRefreshPaused: false,
    retry: vi.fn(),
    loadMore: vi.fn(),
    ...overrides
  };
}

afterEach(cleanup);

describe("orders panel load states", () => {
  test("loading: shows the loading note and marks the table data-loading", async () => {
    const gate = deferred<{ orders: PortalCoinOrder[]; nextCursor: null }>();
    renderPanel({ commerceClient: commerceClient(() => gate.promise) });
    // The loading copy renders twice by design: the inline note above the
    // table AND the loading row inside the table.
    expect(screen.getAllByText("正在加载商城订单…")).toHaveLength(2);
    expect(screen.getByRole("region", { name: "可滚动订单流水表格" }))
      .toHaveAttribute("data-loading", "true");
    gate.resolve({ orders: [ORDER], nextCursor: null });
    await screen.findByRole("button", { name: /order_consumption_001/ });
  });

  test("success: one delivered order renders its ref", async () => {
    renderPanel({
      commerceClient: commerceClient(async () => ({ orders: [ORDER], nextCursor: null }))
    });
    await screen.findByRole("button", { name: /order_consumption_001/ });
    expect(screen.queryByText("正在加载商城订单…")).toBeNull();
  });

  test("empty: zero orders renders the empty state", async () => {
    renderPanel({
      commerceClient: commerceClient(async () => ({ orders: [], nextCursor: null }))
    });
    await screen.findByText("暂无记录");
    expect(screen.getByText("商城购买、服务记录与钱包流水会在这里统一显示。")).toBeInTheDocument();
  });

  test("error: commerce_unavailable shows the partial-failure note + retry; retry recovers", async () => {
    const listOrders = vi.fn()
      .mockRejectedValueOnce(new PortalCoinCommerceClientError("commerce_unavailable", true))
      .mockResolvedValue({ orders: [ORDER], nextCursor: null });
    renderPanel({ commerceClient: commerceClient(listOrders as never) });
    await screen.findByText("部分商城订单暂不可用");
    fireEvent.click(screen.getByRole("button", { name: "重试消费订单" }));
    await screen.findByRole("button", { name: /order_consumption_001/ });
    expect(listOrders).toHaveBeenCalledTimes(2);
  });

  test("error: non-retryable failure shows the note but NO retry button", async () => {
    renderPanel({
      commerceClient: commerceClient(async () => {
        throw new PortalCoinCommerceClientError("commerce_request_invalid", false);
      })
    });
    await screen.findByText("部分商城订单暂不可用");
    expect(screen.queryByRole("button", { name: "重试消费订单" })).toBeNull();
  });

  test("error: session-invalid failure calls onSessionInvalid instead of showing a retry", async () => {
    const onSessionInvalid = vi.fn();
    renderPanel({
      commerceClient: commerceClient(async () => {
        throw new PortalCoinCommerceClientError("commerce_session_invalid", false);
      }),
      onSessionInvalid
    });
    await waitFor(() => expect(onSessionInvalid).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: "重试消费订单" })).toBeNull();
  });

  test("malformed: duplicate orderRef inside one page is treated as an error with retry", async () => {
    renderPanel({
      commerceClient: commerceClient(async () => ({
        orders: [ORDER, { ...ORDER, createdAt: "2026-07-27T11:30:00.000Z" }],
        nextCursor: null
      }))
    });
    await screen.findByText("部分商城订单暂不可用");
    expect(screen.getByRole("button", { name: "重试消费订单" })).toBeInTheDocument();
  });

  test("malformed: orders payload that is not an array is treated as an error with retry", async () => {
    renderPanel({
      commerceClient: commerceClient(async () => ({ orders: null, nextCursor: null }))
    });
    await screen.findByText("部分商城订单暂不可用");
    expect(screen.getByRole("button", { name: "重试消费订单" })).toBeInTheDocument();
  });

  test("load more: cursor page appends the older order and calls listOrders with the cursor", async () => {
    const listOrders = vi.fn()
      .mockResolvedValueOnce({
        orders: [ORDER],
        nextCursor: { afterCreatedAt: ORDER.createdAt, afterOrderRef: ORDER.orderRef }
      })
      .mockResolvedValueOnce({ orders: [OLDER_ORDER], nextCursor: null });
    renderPanel({ commerceClient: commerceClient(listOrders as never) });
    await screen.findByRole("button", { name: /order_consumption_001/ });
    fireEvent.click(screen.getByRole("button", { name: "加载更多消费订单" }));
    await screen.findByRole("button", { name: /order_consumption_000/ });
    expect(listOrders).toHaveBeenCalledTimes(2);
    expect(listOrders.mock.calls[1]?.[0]).toEqual({
      sessionRef: "session_alpha",
      limit: 25,
      afterCreatedAt: ORDER.createdAt,
      afterOrderRef: ORDER.orderRef
    });
    expect(screen.queryByRole("button", { name: "加载更多消费订单" })).toBeNull();
  });

  test("load more: double-clicking load-more issues only one page fetch (cursor guard)", async () => {
    const gate = deferred<{ orders: PortalCoinOrder[]; nextCursor: null }>();
    const listOrders = vi.fn()
      .mockResolvedValueOnce({
        orders: [ORDER],
        nextCursor: { afterCreatedAt: ORDER.createdAt, afterOrderRef: ORDER.orderRef }
      })
      .mockImplementationOnce(() => gate.promise);
    renderPanel({ commerceClient: commerceClient(listOrders as never) });
    await screen.findByRole("button", { name: /order_consumption_001/ });
    const button = screen.getByRole("button", { name: "加载更多消费订单" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(listOrders).toHaveBeenCalledTimes(2);
    gate.resolve({ orders: [OLDER_ORDER], nextCursor: null });
    await screen.findByRole("button", { name: /order_consumption_000/ });
    expect(listOrders).toHaveBeenCalledTimes(2);
  });

  test("recharge source: a failing recharge list shows its own note + retry; retry recovers", async () => {
    const rechargeList = vi.fn()
      .mockRejectedValueOnce(new Error("recharge down"))
      .mockResolvedValue([]);
    renderPanel({
      commerceClient: commerceClient(async () => ({ orders: [ORDER], nextCursor: null })),
      rechargeClient: rechargeClient(rechargeList as never)
    });
    await screen.findByText("部分 Coins 充值订单暂不可用");
    fireEvent.click(screen.getByRole("button", { name: "重试充值订单" }));
    await waitFor(() => expect(screen.queryByText("部分 Coins 充值订单暂不可用")).toBeNull());
    expect(rechargeList).toHaveBeenCalledTimes(2);
  });

  test("ledger source: in the merged table the load-more button calls the ledger loadMore", async () => {
    const loadMore = vi.fn();
    renderPanel({
      commerceClient: commerceClient(async () => ({ orders: [ORDER], nextCursor: null })),
      ledger: ledgerSource({
        nextCursor: { afterOccurredAt: LEDGER_ENTRY.occurredAt, afterEntryRef: LEDGER_ENTRY.entryRef },
        loadMore
      })
    });
    await screen.findByRole("button", { name: /order_consumption_001/ });
    expect(screen.getByText("Coins 入账")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "加载更多流水" }));
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  test("ledger source: while loading more, the button is busy and disabled", async () => {
    renderPanel({
      commerceClient: commerceClient(async () => ({ orders: [ORDER], nextCursor: null })),
      ledger: ledgerSource({
        nextCursor: { afterOccurredAt: LEDGER_ENTRY.occurredAt, afterEntryRef: LEDGER_ENTRY.entryRef },
        loadingMore: true
      })
    });
    await screen.findByRole("button", { name: /order_consumption_001/ });
    const button = screen.getByRole("button", { name: "正在加载更多流水…" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
  });

  test("ledger source: a failed ledger page keeps the loaded rows and offers a retry", async () => {
    const loadMore = vi.fn();
    renderPanel({
      commerceClient: commerceClient(async () => ({ orders: [ORDER], nextCursor: null })),
      ledger: ledgerSource({
        loadMoreError: { phase: "error", retryable: true },
        loadMore
      })
    });
    await screen.findByRole("button", { name: /order_consumption_001/ });
    expect(screen.getByText("Coins 入账")).toBeInTheDocument();
    expect(screen.getByText("更多钱包流水加载失败，当前已加载流水仍会保留。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试加载更多流水" }));
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  test("ledger source: a failed ledger shows its own note + retry without inventing rows", async () => {
    const retry = vi.fn();
    renderPanel({
      commerceClient: commerceClient(async () => ({ orders: [ORDER], nextCursor: null })),
      ledger: ledgerSource({
        state: { phase: "error", retryable: true },
        retry
      })
    });
    await screen.findByRole("button", { name: /order_consumption_001/ });
    await screen.findByText("部分钱包流水暂不可用");
    expect(screen.queryByText("Coins 入账")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重试钱包流水" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
