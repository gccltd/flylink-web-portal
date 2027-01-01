import { createElement, useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, test, vi } from "vitest";

import { PortalWalletPanel } from "../features/user-portal/wallet/portal-wallet-panel";
import type {
  PortalWalletReadModel,
  ReadState
} from "../features/user-portal/wallet/use-portal-wallet-read-model";
import { usePortalWalletReadModel } from "../features/user-portal/wallet/use-portal-wallet-read-model";
import type {
  PortalWalletClient,
  PortalWalletLedgerEntry,
  PortalWalletSummary
} from "../features/user-portal/wallet";
import { PortalWalletClientError } from "../features/user-portal/wallet";
import type {
  PortalRechargeModel,
  PortalRechargePaymentMethod
} from "../features/user-portal/recharge";

const ACTIVE_SUMMARY: PortalWalletSummary = {
  status: "active",
  version: 7,
  balances: {
    paidCoins: 120,
    bonusCoins: 30,
    rewardCoins: 5
  },
  spendableUnits: 155,
  heldUnits: 9,
  pendingUnits: 4
};

const NOT_CREATED_SUMMARY: PortalWalletSummary = {
  status: "not_created",
  version: 0,
  balances: {
    paidCoins: 0,
    bonusCoins: 0,
    rewardCoins: 0
  },
  spendableUnits: 0,
  heldUnits: 0,
  pendingUnits: 0
};

const CREDIT_ENTRY: PortalWalletLedgerEntry = {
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

const HELD_ENTRY: PortalWalletLedgerEntry = {
  entryRef: "entry_held_002",
  category: "available_to_held",
  coinType: "bonus_coins",
  amountUnits: 5,
  availableDeltaUnits: -5,
  pendingDeltaUnits: 0,
  heldDeltaUnits: 5,
  totalDeltaUnits: 0,
  relatedOrderRef: "order_wallet_002",
  occurredAt: "2026-07-27T11:00:00.000Z"
};

const CONSUMED_ENTRY: PortalWalletLedgerEntry = {
  entryRef: "entry_consumed_003",
  category: "held_to_consumed",
  coinType: "paid_coins",
  amountUnits: 7,
  availableDeltaUnits: 0,
  pendingDeltaUnits: 0,
  heldDeltaUnits: -7,
  totalDeltaUnits: -7,
  relatedOrderRef: "order_wallet_003",
  occurredAt: "2026-07-27T10:00:00.000Z"
};

const EXPIRED_ENTRY: PortalWalletLedgerEntry = {
  entryRef: "entry_expired_004",
  category: "available_to_expired",
  coinType: "bonus_coins",
  amountUnits: 3,
  availableDeltaUnits: -3,
  pendingDeltaUnits: 0,
  heldDeltaUnits: 0,
  totalDeltaUnits: -3,
  relatedOrderRef: null,
  occurredAt: "2026-07-27T09:00:00.000Z"
};

const RECENT_LEDGER_ENTRIES: PortalWalletLedgerEntry[] = [
  CREDIT_ENTRY,
  HELD_ENTRY,
  {
    ...CREDIT_ENTRY,
    entryRef: "entry_credit_003",
    occurredAt: "2026-07-27T10:00:00.000Z",
    relatedOrderRef: "order_wallet_003"
  },
  {
    ...CREDIT_ENTRY,
    entryRef: "entry_credit_004",
    occurredAt: "2026-07-27T09:00:00.000Z",
    relatedOrderRef: "order_wallet_004"
  },
  {
    ...CREDIT_ENTRY,
    entryRef: "entry_credit_005",
    occurredAt: "2026-07-27T08:00:00.000Z",
    relatedOrderRef: "order_wallet_005"
  },
  {
    ...CREDIT_ENTRY,
    entryRef: "entry_credit_006",
    occurredAt: "2026-07-27T07:00:00.000Z",
    relatedOrderRef: "order_wallet_006"
  }
];

afterEach(cleanup);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
}

function walletModel(
  overrides: Partial<PortalWalletReadModel> = {}
): PortalWalletReadModel {
  return {
    summary: { phase: "ready", value: ACTIVE_SUMMARY },
    ledger: { phase: "ready", value: [CREDIT_ENTRY] },
    nextLedgerCursor: null,
    retrySummary: vi.fn(),
    retryLedger: vi.fn(),
    refreshWallet: vi.fn(),
    loadMoreLedger: vi.fn(),
    ...overrides,
    loadingMoreLedger: overrides.loadingMoreLedger ?? false,
    loadMoreLedgerError: overrides.loadMoreLedgerError ?? null
  };
}

function renderPanel(
  model: PortalWalletReadModel,
  locale: "zh" | "en" = "en",
  onOpenOrderActivity?: () => void
) {
  return render(createElement(PortalWalletPanel, { locale, model, onOpenOrderActivity }));
}

describe("PortalWalletPanel", () => {
  test("maps each Wallet activity header to its ordered entry cell", () => {
    const onOpenOrderActivity = vi.fn();
    renderPanel(walletModel({
      ledger: { phase: "ready", value: [HELD_ENTRY] }
    }), "en", onOpenOrderActivity);

    expect(screen.getByRole("region", { name: "Coins Wallet" })).toBeInTheDocument();
    expect(screen.queryByText("Active")).not.toBeInTheDocument();
    expect(screen.getByText("120", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("30", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("5", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("155", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("9", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("4", { selector: "strong" })).toBeInTheDocument();

    // The recent table keeps the four overview columns. The full bucket
    // breakdown (related order, overall / available / pending / held) now
    // lives in the merged order-activity page behind "查看全部".
    const table = screen.getByRole("table", { name: "Recent Coins Wallet activity" });
    expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "Transaction type",
      "Asset type",
      "Occurred at",
      "Amount"
    ]);
    const heldRow = within(table).getByText(/Reserved for order$/).closest("tr");
    expect(heldRow).not.toBeNull();
    const heldCells = within(heldRow as HTMLElement)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);
    expect(heldCells).toEqual([
      "Reserved for order",
      "Bonus Coins",
      expect.not.stringContaining("2026-07-27T11:00:00.000Z"),
      "-5"
    ]);
    expect(heldRow).not.toHaveTextContent(/available_to_held|bonus_coins/);
    const occurredAt = (heldRow as HTMLElement).querySelector("time");
    expect(occurredAt).toHaveAttribute(
      "dateTime",
      "2026-07-27T11:00:00.000Z"
    );

    fireEvent.click(screen.getByRole("button", { name: "View all activity" }));
    expect(onOpenOrderActivity).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("heading", { name: "All Wallet activity" })).not.toBeInTheDocument();
  });

  test("features current balance with four quota breakdowns and a separate pending reward status", () => {
    renderPanel(walletModel());

    const primaryBalances = document.querySelector(".portal-wallet-balance-grid");
    expect(primaryBalances).not.toBeNull();
    expect(within(primaryBalances as HTMLElement).getAllByRole("term")).toHaveLength(4);
    expect(screen.getByText("Spendable balance")).toBeInTheDocument();
    expect(screen.getByText("Account active")).toBeInTheDocument();
    expect(within(primaryBalances as HTMLElement).getByText("Purchased available"))
      .toBeInTheDocument();
    expect(within(primaryBalances as HTMLElement).getByText("Bonus available"))
      .toBeInTheDocument();
    expect(within(primaryBalances as HTMLElement).getByText("Reward available"))
      .toBeInTheDocument();
    expect(within(primaryBalances as HTMLElement).getByText("Order reserved"))
      .toBeInTheDocument();

    const pendingNote = document.querySelector(".portal-wallet-pending-note");
    expect(pendingNote).not.toBeNull();
    expect(pendingNote).toHaveTextContent(/Pending rewards: 4/);
    expect(pendingNote).toHaveTextContent(/not counted in the spendable balance/);
  });

  test("keeps the balance region named without a heading or manual refresh action", () => {
    const refreshWallet = vi.fn();
    renderPanel(walletModel({ refreshWallet }));

    expect(screen.getByRole("region", { name: "Balance" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Balance" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh Wallet" })).not.toBeInTheDocument();
    expect(refreshWallet).not.toHaveBeenCalled();
  });

  test.each(["zh", "en"] as const)("keeps stale %s balances visible and provides the original retry action", (locale) => {
    const retrySummary = vi.fn();
    renderPanel({ ...walletModel(), retrySummary,
      summaryRefreshError: { phase: "error", retryable: true }
    }, locale);
    expect(screen.getByText("155", { selector: "strong" })).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent(locale === "zh"
      ? "余额更新失败，当前为上次数据。"
      : "Balance update failed. Showing the last available data.");
    fireEvent.click(screen.getByRole("button", { name: locale === "zh" ? "重试余额" : "Retry balance" }));
    expect(retrySummary).toHaveBeenCalledOnce();
  });

  test("keeps stale activity visible and does not offer retry for a nonretryable failure", () => {
    const retryLedger = vi.fn();
    renderPanel({ ...walletModel(), retryLedger,
      ledgerRefreshError: { phase: "error", retryable: false }
    }, "zh");
    expect(screen.getByRole("alert")).toHaveTextContent("账单更新失败，当前为上次数据。");
    expect(within(screen.getByRole("table", { name: "近期 Coins 钱包流水" })).getByText(/Coins 入账$/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "重试流水" })).not.toBeInTheDocument();
    expect(retryLedger).not.toHaveBeenCalled();
  });

  test("shows stale empty activity with retry and refreshes once on mount when history browsing paused the poll", () => {
    const retryLedger = vi.fn();
    const onOpenOrderActivity = vi.fn();
    renderPanel({ ...walletModel(), retryLedger,
      ledger: { phase: "empty", value: [] },
      ledgerRefreshError: { phase: "unavailable", retryable: true },
      ledgerAutoRefreshPaused: true
    }, "zh", onOpenOrderActivity);
    expect(screen.getByText("账单更新失败，当前为上次数据。")).toBeVisible();
    expect(screen.getByText("暂无钱包流水。")).toBeVisible();
    // The history notice lives on the merged order-activity page now.
    expect(screen.queryByText("正在查看历史记录")).not.toBeInTheDocument();
    // Mount refresh: returning from the merged page resumes the poll.
    expect(retryLedger).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "查看全部" }));
    expect(onOpenOrderActivity).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "重试流水" }));
    expect(retryLedger).toHaveBeenCalledTimes(2);
  });

  test("shows signed Wallet changes in recent activity", () => {
    renderPanel(walletModel({
      ledger: {
        phase: "ready",
        value: [CREDIT_ENTRY, HELD_ENTRY, CONSUMED_ENTRY, EXPIRED_ENTRY, {
          entryRef: "entry_giftcard_purchase_005",
          category: "giftcard_purchase_debit",
          coinType: "paid_coins",
          amountUnits: 20,
          availableDeltaUnits: -20,
          pendingDeltaUnits: 0,
          heldDeltaUnits: 0,
          totalDeltaUnits: -20,
          relatedOrderRef: null,
          occurredAt: "2026-07-27T08:00:00.000Z"
        }]
      }
    }));

    const table = screen.getByRole("table", {
      name: "Recent Coins Wallet activity"
    });
    expect(within(table).getAllByRole("columnheader").map((header) => header.textContent))
      .toEqual(["Transaction type", "Asset type", "Occurred at", "Amount"]);
    expect(within(within(table).getByText(/Coins credited$/).closest("tr") as HTMLElement)
      .getAllByRole("cell").at(-1)).toHaveTextContent("+40");
    expect(within(within(table).getByText(/Reserved for order$/).closest("tr") as HTMLElement)
      .getAllByRole("cell").at(-1)).toHaveTextContent("-5");
    expect(within(within(table).getByText(/Purchase completed$/).closest("tr") as HTMLElement)
      .getAllByRole("cell").at(-1)).toHaveTextContent("-7");
    expect(within(within(table).getByText(/Available balance expired$/).closest("tr") as HTMLElement)
      .getAllByRole("cell").at(-1)).toHaveTextContent("-3");
    expect(within(within(table).getByText(/Gift card purchase$/).closest("tr") as HTMLElement)
      .getAllByRole("cell").at(-1)).toHaveTextContent("-20");
  });

  test.each([
    { locale: "en" as const, pending: "Pending balance reversed", available: "Available balance reversed", all: "View all activity" },
    { locale: "zh" as const, pending: "待确认余额撤回", available: "可用余额撤回", all: "查看全部" }
  ])("renders $locale reversal labels and bucket deltas without deducting twice", ({ locale, pending, available, all }) => {
    const entries: PortalWalletLedgerEntry[] = [
      {
        ...CONSUMED_ENTRY,
        entryRef: "entry_pending_reversed",
        category: "pending_to_reversed",
        coinType: "reward_coins",
        amountUnits: 7,
        availableDeltaUnits: 0,
        pendingDeltaUnits: -7,
        heldDeltaUnits: 0,
        totalDeltaUnits: -7
      },
      {
        ...EXPIRED_ENTRY,
        entryRef: "entry_available_reversed",
        category: "available_to_reversed",
        coinType: "reward_coins",
        amountUnits: 11,
        availableDeltaUnits: -11,
        pendingDeltaUnits: 0,
        heldDeltaUnits: 0,
        totalDeltaUnits: -11
      }
    ];
    const onOpenOrderActivity = vi.fn();
    renderPanel(walletModel({ ledger: { phase: "ready", value: entries } }), locale, onOpenOrderActivity);
    const cells = (label: string) => within(screen.getByText(new RegExp(label + "$")).closest("tr") as HTMLElement)
      .getAllByRole("cell").map(cell => cell.textContent);
    expect(cells(pending).at(-1)).toBe("-7");
    expect(cells(available).at(-1)).toBe("-11");
    expect(screen.queryByText("-14")).not.toBeInTheDocument();
    expect(screen.queryByText("-22")).not.toBeInTheDocument();
    expect(screen.getByText("155", { selector: "strong" })).toBeInTheDocument();

    // The bucket breakdown (overall / available / pending / held) now
    // lives in the merged order-activity page behind "查看全部".
    fireEvent.click(screen.getByRole("button", { name: all }));
    expect(onOpenOrderActivity).toHaveBeenCalledTimes(1);
    expect(document.body).not.toHaveTextContent(/pending_to_reversed|available_to_reversed/);
  });

  test("shows only five recent ledger entries and hands the full list to the merged page", () => {
    const loadMoreLedger = vi.fn();
    const onOpenOrderActivity = vi.fn();
    renderPanel(walletModel({
      ledger: { phase: "ready", value: RECENT_LEDGER_ENTRIES },
      loadMoreLedger
    }), "en", onOpenOrderActivity);

    const recentTable = screen.getByRole("table", {
      name: "Recent Coins Wallet activity"
    });
    expect(within(recentTable).getAllByRole("row")).toHaveLength(6);
    expect(screen.queryByText("order_wallet_006")).not.toBeInTheDocument();
    expect(loadMoreLedger).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "View all activity" }));
    expect(onOpenOrderActivity).toHaveBeenCalledTimes(1);
    expect(loadMoreLedger).not.toHaveBeenCalled();
    // Still the recent list: the full list lives on the merged page.
    expect(screen.getByRole("table", {
      name: "Recent Coins Wallet activity"
    })).toBeInTheDocument();
    expect(screen.queryByText("order_wallet_006")).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Coins Wallet activity" })).toBeNull();
  });

  test("refreshes the first ledger page once on mount only when history browsing paused the poll", () => {
    const pausedRetry = vi.fn();
    const { unmount } = renderPanel({ ...walletModel(), retryLedger: pausedRetry, ledgerAutoRefreshPaused: true });
    expect(pausedRetry).toHaveBeenCalledTimes(1);
    unmount();
    const freshRetry = vi.fn();
    renderPanel({ ...walletModel(), retryLedger: freshRetry, ledgerAutoRefreshPaused: false });
    expect(freshRetry).not.toHaveBeenCalled();
  });


  test("explains Wallet rules without inventing expiry or payment-provider data", () => {
    renderPanel(walletModel());

    const guide = screen.getByRole("complementary", { name: "Wallet guide" });
    expect(within(guide).getByText("Coins asset guide")).toBeInTheDocument();
    expect(within(guide).getByText("Usage and deduction rules")).toBeInTheDocument();
    expect(within(guide).getByText("Expiry and order reserves"))
      .toBeInTheDocument();
    // Rule entries expand in place with the same backed wording.
    const rule = within(guide).getByRole("button", { name: /Coins asset guide/ });
    expect(rule).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(rule);
    expect(rule).toHaveAttribute("aria-expanded", "true");
    expect(within(guide).getByText(/Purchased Coins come from recharge/)).toBeInTheDocument();
    expect(guide).not.toHaveTextContent(/30 days|expires in|PayPal|Sandbox|Store orders/i);
  });

  test("filters recent bills by type locally without refetching, and folds FAQ answers", () => {
    const retryLedger = vi.fn();
    const refreshWallet = vi.fn();
    renderPanel(walletModel({
      ledger: {
        phase: "ready",
        value: [CREDIT_ENTRY, HELD_ENTRY, CONSUMED_ENTRY, EXPIRED_ENTRY]
      },
      retryLedger,
      refreshWallet
    }), "zh");

    const table = () => screen.getByRole("table", { name: "近期 Coins 钱包流水" });
    expect(within(table()).getAllByRole("row")).toHaveLength(5);
    const pickFilter = (label: string) => {
      fireEvent.click(screen.getByRole("button", { name: /账单类型/ }));
      fireEvent.click(screen.getByRole("option", { name: label }));
    };
    // No native select on the wallet surface.
    expect(document.querySelector("select")).toBeNull();
    pickFilter("Coins 入账");
    expect(within(table()).getAllByRole("row")).toHaveLength(2);
    expect(within(table()).getByText(/Coins 入账$/)).toBeInTheDocument();
    expect(within(table()).queryByText(/消费完成$/)).not.toBeInTheDocument();
    pickFilter("订单预留");
    expect(within(table()).getByText(/订单预留$/)).toBeInTheDocument();
    expect(within(table()).getByText("-5")).toHaveClass("portal-wallet-ledger-delta--negative");
    pickFilter("全部类型");
    expect(within(table()).getByText("+40")).toHaveClass("portal-wallet-ledger-delta--positive");
    // Filtering is local over the loaded page: no wallet refetch.
    expect(retryLedger).not.toHaveBeenCalled();
    expect(refreshWallet).not.toHaveBeenCalled();

    const faq = screen.getByRole("button", { name: /充值后多久到账？/ });
    expect(faq).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(faq);
    expect(faq).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/实际支付结果及 Coins 到账状态以系统为准/)).toBeInTheDocument();
    fireEvent.click(faq);
    expect(faq).toHaveAttribute("aria-expanded", "false");
    expect(retryLedger).not.toHaveBeenCalled();
  });

  test("does not add a ledger-scroll focus stop to the mobile layout", () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 720
    });
    try {
      renderPanel(walletModel({
        ledger: { phase: "ready", value: [HELD_ENTRY] }
      }));

      const wrapper = document.querySelector(".portal-wallet-ledger-wrap");
      expect(wrapper).not.toBeNull();
      expect(wrapper).not.toHaveAttribute("role");
      expect(wrapper).not.toHaveAttribute("aria-label");
      expect(wrapper).not.toHaveAttribute("tabindex");
      expect(screen.queryByRole("region", {
        name: "Coins Wallet activity table"
      })).toBeNull();
    } finally {
      cleanup();
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: originalWidth
      });
    }
  });

  test.each<{
    state: ReadState<PortalWalletSummary>;
    message: string;
    retry: boolean;
  }>([
    {
      state: { phase: "loading" },
      message: "Loading Wallet balance",
      retry: false
    },
    {
      state: { phase: "empty", value: NOT_CREATED_SUMMARY },
      message: "No Coins have been credited yet. Your Wallet will activate automatically after the first successful recharge.",
      retry: false
    },
    {
      state: { phase: "unavailable", retryable: false },
      message: "Wallet balance is unavailable.",
      retry: false
    },
    {
      state: { phase: "unavailable", retryable: true },
      message: "Wallet balance is unavailable.",
      retry: true
    },
    {
      state: { phase: "error", retryable: false },
      message: "Wallet balance could not be loaded.",
      retry: false
    },
    {
      state: { phase: "error", retryable: true },
      message: "Wallet balance could not be loaded.",
      retry: true
    }
  ])("renders summary phase $state.phase without synthesizing a balance", ({
    state,
    message,
    retry
  }) => {
    const retrySummary = vi.fn();
    renderPanel(walletModel({ summary: state, retrySummary }));

    // Loading renders a same-geometry skeleton (aria-labelled, no
    // visible interim balance); other phases render their message.
    if (state.phase === "loading") {
      expect(screen.getByLabelText(message)).toHaveClass("portal-wallet-skeleton");
      expect(screen.getByLabelText(message)).toHaveAttribute("aria-busy", "true");
    } else {
      expect(screen.getByText(message)).toBeInTheDocument();
    }
    expect(screen.queryByText("155", { selector: "dd" })).not.toBeInTheDocument();
    const retryButton = screen.queryByRole("button", { name: "Retry balance" });
    if (retry) {
      expect(retryButton).toBeInTheDocument();
      fireEvent.click(retryButton as HTMLButtonElement);
      expect(retrySummary).toHaveBeenCalledTimes(1);
    } else {
      expect(retryButton).not.toBeInTheDocument();
    }
  });

  test.each([
    {
      locale: "en" as const,
      statusLabel: "Awaiting first credit",
      emptyMessage: "No Coins have been credited yet. Your Wallet will activate automatically after the first successful recharge."
    },
    {
      locale: "zh" as const,
      statusLabel: "待首次入账",
      emptyMessage: "尚无 Coins 入账。首次充值到账后，钱包将自动启用。"
    }
  ])("renders the $locale first-credit Wallet state", ({
    locale,
    statusLabel,
    emptyMessage
  }) => {
    renderPanel(walletModel({
      summary: { phase: "empty", value: NOT_CREATED_SUMMARY }
    }), locale);

    expect(screen.getByText(statusLabel)).toHaveClass("portal-wallet-status-pill");
    expect(screen.getByText(emptyMessage)).toHaveAttribute("role", "status");
  });

  test.each<{
    state: ReadState<PortalWalletLedgerEntry[]>;
    message: string;
    retry: boolean;
  }>([
    {
      state: { phase: "loading" },
      message: "Loading Wallet activity",
      retry: false
    },
    {
      state: { phase: "empty", value: [] },
      message: "No Wallet activity yet.",
      retry: false
    },
    {
      state: { phase: "unavailable", retryable: false },
      message: "Wallet activity is unavailable.",
      retry: false
    },
    {
      state: { phase: "unavailable", retryable: true },
      message: "Wallet activity is unavailable.",
      retry: true
    },
    {
      state: { phase: "error", retryable: false },
      message: "Wallet activity could not be loaded.",
      retry: false
    },
    {
      state: { phase: "error", retryable: true },
      message: "Wallet activity could not be loaded.",
      retry: true
    }
  ])("renders ledger phase $state.phase and only exposes valid retry", ({
    state,
    message,
    retry
  }) => {
    const retryLedger = vi.fn();
    renderPanel(walletModel({ ledger: state, retryLedger }));

    // Loading renders a same-geometry skeleton (aria-labelled, no
    // visible interim balance); other phases render their message.
    if (state.phase === "loading") {
      expect(screen.getByLabelText(message)).toHaveClass("portal-wallet-skeleton");
      expect(screen.getByLabelText(message)).toHaveAttribute("aria-busy", "true");
    } else {
      expect(screen.getByText(message)).toBeInTheDocument();
    }
    const retryButton = screen.queryByRole("button", { name: "Retry activity" });
    if (retry) {
      expect(retryButton).toBeInTheDocument();
      fireEvent.click(retryButton as HTMLButtonElement);
      expect(retryLedger).toHaveBeenCalledTimes(1);
    } else {
      expect(retryButton).not.toBeInTheDocument();
    }
  });





  test("keeps the Wallet overview focused on balances, recent activity, and rules while recharge is unavailable", () => {
    renderPanel(walletModel());

    expect(screen.getByRole("region", { name: "Balance" }))
      .toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Transactions" }))
      .toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Wallet guide" }))
      .toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Recharge Coins" }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole("list", {
      name: "Coins recharge denominations"
    })).not.toBeInTheDocument();
  });

  test.each([
    {
      locale: "en" as const,
      heading: "Coins Wallet",
      button: "Recharge Coins",
    },
    {
      locale: "zh" as const,
      heading: "Coins 钱包",
      button: "充值 Coins",
    },
  ])("keeps the $locale recharge section inline without creating an order on entry", ({
    locale,
    heading,
    button,
  }) => {
    const openDialog = vi.fn();
    const rechargeModel: PortalRechargeModel = {
      available: true,
      dialogOpen: false,
      offers: [],
      offersState: { status: "ready" },
      activeOrder: null,
      busy: false,
      error: null,
      openDialog,
      closeDialog: vi.fn(),
      retryOffers: vi.fn(),
      createOrder: vi.fn(async () => undefined),
      continueOrderPayment: vi.fn(() => "not_applicable" as const),
    };
    render(createElement(PortalWalletPanel, {
      locale,
      model: walletModel(),
      rechargeModel,
    }));

    const wallet = screen.getByRole("region", { name: heading });
    expect(within(wallet).queryByRole("banner")).not.toBeInTheDocument();
    expect(within(wallet).getByRole("heading", { name: button })).toBeInTheDocument();
    expect(wallet).not.toHaveTextContent(
      /PayPal|Sandbox|USD|adapter|支付宝|Alipay|微信支付|WeChat/i,
    );
    expect(openDialog).not.toHaveBeenCalled();
    expect(rechargeModel.createOrder).not.toHaveBeenCalled();
  });

  test("shows the Alipay/WeChat switch from the selected offer and delegates selection", () => {
    const selectPaymentMethod = vi.fn();
    const rechargeModel: PortalRechargeModel = {
      available: true,
      dialogOpen: false,
      offers: [{
        offerRef: "coins_30",
        quoteVersion: 1,
        paidCoinUnits: 30,
        amountMinor: 3000,
        currency: "CNY",
        currencyExponent: 2,
        paymentMethods: ["alipay", "wechat_pay"],
        bonusCoinUnits: 0,
      }],
      offersState: { status: "ready" },
      activeOrder: null,
      busy: false,
      error: null,
      selectedPaymentMethod: "alipay",
      selectPaymentMethod,
      openDialog: vi.fn(),
      closeDialog: vi.fn(),
      retryOffers: vi.fn(),
      createOrder: vi.fn(async () => undefined),
      continueOrderPayment: vi.fn(() => "not_applicable" as const),
    };
    render(createElement(PortalWalletPanel, {
      locale: "zh",
      model: walletModel(),
      rechargeModel,
    }));

    const switchGroup = screen.getByRole("radiogroup", { name: "支付方式" });
    expect(within(switchGroup).getByRole("radio", { name: /支付宝/ }))
      .toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(switchGroup).getByRole("radio", { name: /微信支付/ }));
    expect(selectPaymentMethod).toHaveBeenCalledExactlyOnceWith("wechat_pay");
    // Switching alone never creates an order.
    expect(rechargeModel.createOrder).not.toHaveBeenCalled();
  });

  /*
   * Stateful harness for the channel-avoidance tests: the panel's
   * silent sync only lands when selectPaymentMethod actually moves
   * the shared selection, like the real hook does.
   */
  function StatefulWalletPanel({
    offers,
    initialMethod,
    onSelectMethod
  }: {
    offers: PortalRechargeModel["offers"];
    initialMethod: PortalRechargePaymentMethod;
    onSelectMethod?: (method: PortalRechargePaymentMethod) => void;
  }) {
    const [selectedPaymentMethod, setSelectedPaymentMethod] =
      useState<PortalRechargePaymentMethod>(initialMethod);
    const rechargeModel: PortalRechargeModel = {
      available: true,
      dialogOpen: false,
      offers,
      offersState: { status: "ready" },
      activeOrder: null,
      busy: false,
      error: null,
      selectedPaymentMethod,
      selectPaymentMethod: (method) => {
        onSelectMethod?.(method);
        setSelectedPaymentMethod(method);
      },
      openDialog: vi.fn(),
      closeDialog: vi.fn(),
      retryOffers: vi.fn(),
      createOrder: vi.fn(async () => undefined),
      continueOrderPayment: vi.fn(() => "not_applicable" as const)
    };
    return createElement(PortalWalletPanel, {
      locale: "zh" as const,
      model: walletModel(),
      rechargeModel
    });
  }

  const avoidanceOffer = (units: number) => ({
    offerRef: `coins_${units}`,
    quoteVersion: 1,
    paidCoinUnits: units,
    amountMinor: units * 100,
    currency: "CNY",
    currencyExponent: 2,
    paymentMethods: ["alipay", "wechat_pay"] as const,
    bonusCoinUnits: 0
  });

  test("wallet channel avoidance: WeChat exists only on 30/50 tiers, selection silently lands on Alipay", () => {
    const onSelectMethod = vi.fn();
    render(createElement(StatefulWalletPanel, {
      offers: [avoidanceOffer(30), avoidanceOffer(10), avoidanceOffer(100)],
      initialMethod: "wechat_pay",
      onSelectMethod
    }));

    // Both wallet hint lines are gone (Yi 2027-01-01): neither the
    // generic instruction nor the static WeChat rule note renders
    // above the tiers any more.
    expect(screen.queryByText("选择充值额度，确认金额后完成支付。"))
      .toBeNull();
    expect(screen.queryByText("微信支付仅支持30/50元，其他金额请使用支付宝。"))
      .toBeNull();
    // Default tier is the catalog's first (30): both channels are
    // offered and the WeChat selection stands.
    const switchGroup = screen.getByRole("radiogroup", { name: "支付方式" });
    expect(within(switchGroup).getByRole("radio", { name: /微信支付/ }))
      .toHaveAttribute("aria-checked", "true");
    expect(onSelectMethod).not.toHaveBeenCalled();

    // Pick 10 Coins: the WeChat option is not rendered at all (not
    // greyed, not disabled — absent), the single remaining channel
    // renders no switch, and the selection silently lands on Alipay
    // with no added hint, toast or alert anywhere.
    fireEvent.click(screen.getByRole("radio", { name: /选择 10 Coins/ }));
    expect(screen.queryByRole("radiogroup", { name: "支付方式" }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /微信支付/ }))
      .not.toBeInTheDocument();
    expect(onSelectMethod).toHaveBeenCalledExactlyOnceWith("alipay");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/已为你切换|已自动切换/);
    expect(screen.queryByText("微信支付仅支持30/50元，其他金额请使用支付宝。"))
      .toBeNull();

    // Back to 30: the WeChat option returns, but the selection is
    // not forced back — Alipay stays selected.
    fireEvent.click(screen.getByRole("radio", { name: /选择 30 Coins/ }));
    const restoredGroup = screen.getByRole("radiogroup", { name: "支付方式" });
    expect(within(restoredGroup).getByRole("radio", { name: /微信支付/ }))
      .toHaveAttribute("aria-checked", "false");
    expect(within(restoredGroup).getByRole("radio", { name: /支付宝/ }))
      .toHaveAttribute("aria-checked", "true");
    expect(onSelectMethod).toHaveBeenCalledTimes(1);
  });

  test("wallet default tier is pinned to 30 Coins even when the catalog lists it last", () => {
    render(createElement(StatefulWalletPanel, {
      offers: [avoidanceOffer(10), avoidanceOffer(100), avoidanceOffer(300), avoidanceOffer(30)],
      initialMethod: "alipay",
      onSelectMethod: vi.fn()
    }));

    // Zero clicks, catalog order shuffled: the 30 Coins tier is the
    // selected one even though it is the catalog's last entry — the
    // default is pinned to the tier, not to the first position.
    expect(screen.getByRole("radio", { name: /选择 30 Coins/ }))
      .toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /选择 10 Coins/ }))
      .toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("radio", { name: /选择 300 Coins/ }))
      .toHaveAttribute("aria-checked", "false");
  });

  test("wallet default tier falls back to the first tier when the catalog has no 30 Coins tier", () => {
    render(createElement(StatefulWalletPanel, {
      offers: [avoidanceOffer(50), avoidanceOffer(10)],
      initialMethod: "alipay",
      onSelectMethod: vi.fn()
    }));

    expect(screen.getByRole("radio", { name: /选择 50 Coins/ }))
      .toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /选择 10 Coins/ }))
      .toHaveAttribute("aria-checked", "false");
  });

  test("wallet tier whose declared methods all filter out says no method is available and disables recharge", () => {
    // A WeChat-only tier outside 30 / 50: declared methods are
    // non-empty, the effective list is empty. No fake switch — the
    // section says the amount has no usable payment method and the
    // capsule cannot create an order.
    const rechargeModel: PortalRechargeModel = {
      available: true,
      dialogOpen: false,
      offers: [
        {
          offerRef: "coins_10_wechat_only",
          quoteVersion: 1,
          paidCoinUnits: 10,
          amountMinor: 1000,
          currency: "CNY",
          currencyExponent: 2,
          paymentMethods: ["wechat_pay"],
          bonusCoinUnits: 0
        },
        avoidanceOffer(30)
      ],
      offersState: { status: "ready" },
      activeOrder: null,
      busy: false,
      error: null,
      selectedPaymentMethod: "alipay",
      selectPaymentMethod: vi.fn(),
      openDialog: vi.fn(),
      closeDialog: vi.fn(),
      retryOffers: vi.fn(),
      createOrder: vi.fn(async () => undefined),
      continueOrderPayment: vi.fn(() => "not_applicable" as const)
    };
    render(createElement(PortalWalletPanel, {
      locale: "zh",
      model: walletModel(),
      rechargeModel
    }));

    // The default selection is the pinned 30 Coins tier (Yi
    // 2027-01-01), which has usable channels — no notice on load
    // even though the catalog lists the unusable tier first.
    expect(screen.queryByText("该金额暂无可用的支付方式。"))
      .not.toBeInTheDocument();

    // Picking the unusable tier shows the notice and disables the
    // capsule; no fake switch is rendered.
    fireEvent.click(screen.getByRole("radio", { name: /选择 10 Coins/ }));
    expect(screen.getByText("该金额暂无可用的支付方式。")).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "支付方式" }))
      .not.toBeInTheDocument();
    const submit = screen.getByRole("button", { name: "立即充值" });
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    expect(rechargeModel.createOrder).not.toHaveBeenCalled();

    // A tier with a usable channel clears the notice and re-enables.
    fireEvent.click(screen.getByRole("radio", { name: /选择 30 Coins/ }));
    expect(screen.queryByText("该金额暂无可用的支付方式。"))
      .not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "立即充值" }))
      .not.toBeDisabled();
  });

  test("wallet channel avoidance never syncs while the recharge dialog is open", () => {
    // The dialog shares the selection and owns it while open: its
    // recovery states let the user pick WeChat before choosing a
    // 30 / 50 tier there. The panel's selected tier (10) must not
    // stomp that pick back to Alipay.
    const selectPaymentMethod = vi.fn();
    const rechargeModel: PortalRechargeModel = {
      available: true,
      dialogOpen: true,
      offers: [avoidanceOffer(10), avoidanceOffer(30)],
      offersState: { status: "ready" },
      activeOrder: null,
      busy: false,
      error: null,
      selectedPaymentMethod: "wechat_pay",
      selectPaymentMethod,
      openDialog: vi.fn(),
      closeDialog: vi.fn(),
      retryOffers: vi.fn(),
      createOrder: vi.fn(async () => undefined),
      continueOrderPayment: vi.fn(() => "not_applicable" as const)
    };
    render(createElement(PortalWalletPanel, {
      locale: "zh",
      model: walletModel(),
      rechargeModel
    }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(selectPaymentMethod).not.toHaveBeenCalled();
  });

  test("wallet channel avoidance skips v1 catalogs with no declared methods", () => {
    // v1 projection: paymentMethods empty, channels unknown. The
    // whole avoidance logic stays out of the way — no notice, no
    // disabled capsule, no selection sync.
    const selectPaymentMethod = vi.fn();
    const v1Offer = (units: number) => ({
      offerRef: `coins_v1_${units}`,
      quoteVersion: 1,
      paidCoinUnits: units,
      amountMinor: units * 100,
      currency: "CNY",
      currencyExponent: 2,
      paymentMethods: [] as const,
      bonusCoinUnits: 0
    });
    const rechargeModel: PortalRechargeModel = {
      available: true,
      dialogOpen: false,
      offers: [v1Offer(10), v1Offer(30)],
      offersState: { status: "ready" },
      activeOrder: null,
      busy: false,
      error: null,
      selectedPaymentMethod: "wechat_pay",
      selectPaymentMethod,
      openDialog: vi.fn(),
      closeDialog: vi.fn(),
      retryOffers: vi.fn(),
      createOrder: vi.fn(async () => undefined),
      continueOrderPayment: vi.fn(() => "not_applicable" as const)
    };
    render(createElement(PortalWalletPanel, {
      locale: "zh",
      model: walletModel(),
      rechargeModel
    }));

    expect(screen.queryByText("该金额暂无可用的支付方式。"))
      .not.toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "支付方式" }))
      .not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "立即充值" }))
      .not.toBeDisabled();
    expect(selectPaymentMethod).not.toHaveBeenCalled();
  });
});

describe("usePortalWalletReadModel", () => {
  test("keeps current reads live across the Portal StrictMode effect probe", async () => {
    const client: PortalWalletClient = {
      getSummary: vi.fn(async () => ACTIVE_SUMMARY),
      listLedger: vi.fn(async () => ({ entries: [], nextCursor: null }))
    };
    const { result } = renderHook(() => usePortalWalletReadModel({
      client,
      sessionRef: "session_wallet_001",
      sessionGeneration: 1,
      loadLedger: false,
      onSessionInvalid: vi.fn()
    }), { reactStrictMode: true });

    await waitFor(() => {
      expect(result.current.summary).toEqual({
        phase: "ready",
        value: ACTIVE_SUMMARY
      });
    });
  });

  test("loads authenticated summary eagerly and ledger only while Wallet is open", async () => {
    const client: PortalWalletClient = {
      getSummary: vi.fn(async () => ACTIVE_SUMMARY),
      listLedger: vi.fn(async () => ({ entries: [], nextCursor: null }))
    };
    const onSessionInvalid = vi.fn();
    const { result, rerender } = renderHook(
      (props: {
        loadLedger: boolean;
        onSessionInvalid: () => void;
      }) => usePortalWalletReadModel({
        client,
        sessionRef: "session_wallet_001",
        sessionGeneration: 1,
        ...props
      }),
      {
        initialProps: {
          loadLedger: false,
          onSessionInvalid
        }
      }
    );

    await waitFor(() => {
      expect(result.current.summary).toEqual({
        phase: "ready",
        value: ACTIVE_SUMMARY
      });
    });
    expect(client.getSummary).toHaveBeenCalledWith({
      sessionRef: "session_wallet_001"
    });
    expect(client.listLedger).not.toHaveBeenCalled();
    expect(result.current.ledger).toEqual({
      phase: "unavailable",
      retryable: false
    });

    rerender({
      loadLedger: false,
      onSessionInvalid: vi.fn()
    });
    expect(client.getSummary).toHaveBeenCalledTimes(1);

    rerender({
      loadLedger: true,
      onSessionInvalid: vi.fn()
    });
    await waitFor(() => {
      expect(result.current.ledger).toEqual({
        phase: "empty",
        value: []
      });
    });
    expect(client.getSummary).toHaveBeenCalledTimes(2);
    expect(client.listLedger).toHaveBeenCalledWith({
      sessionRef: "session_wallet_001",
      limit: 25
    });

    rerender({
      loadLedger: false,
      onSessionInvalid: vi.fn()
    });
    await waitFor(() => {
      expect(result.current.ledger).toEqual({
        phase: "unavailable",
        retryable: false
      });
    });
    rerender({
      loadLedger: true,
      onSessionInvalid: vi.fn()
    });
    await waitFor(() => {
      expect(client.listLedger).toHaveBeenCalledTimes(2);
    });
  });

  test("maps not-created, missing client, and exact client failures without inventing zero", async () => {
    const unavailableClient: PortalWalletClient = {
      getSummary: vi.fn(async () => {
        throw new PortalWalletClientError("wallet_unavailable", false);
      }),
      listLedger: vi.fn(async () => {
        throw new PortalWalletClientError("wallet_request_invalid", false);
      })
    };
    const initialProps: {
      client: PortalWalletClient | null;
      revision: number;
    } = {
      client: unavailableClient,
      revision: 1
    };
    const { result, rerender } = renderHook(
      (props: {
        client: PortalWalletClient | null;
        revision: number;
      }) => usePortalWalletReadModel({
        client: props.client,
        sessionRef: "session_wallet_001",
        sessionGeneration: props.revision,
        loadLedger: true,
        onSessionInvalid: vi.fn()
      }),
      {
        initialProps
      }
    );

    await waitFor(() => {
      expect(result.current.summary).toEqual({
        phase: "unavailable",
        retryable: true
      });
      expect(result.current.ledger).toEqual({
        phase: "error",
        retryable: false
      });
    });

    rerender({ client: null, revision: 2 });
    expect(result.current.summary).toEqual({
      phase: "unavailable",
      retryable: false
    });
    expect(result.current.ledger).toEqual({
      phase: "unavailable",
      retryable: false
    });

    const notCreatedClient: PortalWalletClient = {
      getSummary: vi.fn(async () => NOT_CREATED_SUMMARY),
      listLedger: vi.fn(async () => ({ entries: [], nextCursor: null }))
    };
    rerender({ client: notCreatedClient, revision: 3 });
    await waitFor(() => {
      expect(result.current.summary).toEqual({
        phase: "empty",
        value: NOT_CREATED_SUMMARY
      });
    });
  });

  test("retries only the requested channel", async () => {
    const client: PortalWalletClient = {
      getSummary: vi.fn(async () => {
        throw new Error("synthetic summary failure");
      }),
      listLedger: vi.fn(async () => {
        throw new PortalWalletClientError("wallet_request_failed", true);
      })
    };
    const { result } = renderHook(() => usePortalWalletReadModel({
      client,
      sessionRef: "session_wallet_001",
      sessionGeneration: 1,
      loadLedger: true,
      onSessionInvalid: vi.fn()
    }));

    await waitFor(() => {
      expect(result.current.summary).toEqual({
        phase: "error",
        retryable: true
      });
      expect(result.current.ledger).toEqual({
        phase: "error",
        retryable: true
      });
    });

    act(() => result.current.retrySummary());
    await waitFor(() => expect(client.getSummary).toHaveBeenCalledTimes(2));
    expect(client.listLedger).toHaveBeenCalledTimes(1);

    act(() => result.current.retryLedger());
    await waitFor(() => expect(client.listLedger).toHaveBeenCalledTimes(2));
    expect(client.getSummary).toHaveBeenCalledTimes(2);
  });

  test("refreshes summary and the visible ledger through one Wallet invalidation", async () => {
    const client: PortalWalletClient = {
      getSummary: vi.fn(async () => ACTIVE_SUMMARY),
      listLedger: vi.fn(async () => ({ entries: [], nextCursor: null }))
    };
    const { result } = renderHook(() => usePortalWalletReadModel({
      client,
      sessionRef: "session_wallet_001",
      sessionGeneration: 1,
      loadLedger: true,
      onSessionInvalid: vi.fn()
    }));

    await waitFor(() => {
      expect(result.current.summary.phase).toBe("ready");
      expect(result.current.ledger.phase).toBe("empty");
    });
    expect(client.getSummary).toHaveBeenCalledTimes(1);
    expect(client.listLedger).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.refreshWallet();
    });
    await waitFor(() => {
      expect(client.getSummary).toHaveBeenCalledTimes(2);
      expect(client.listLedger).toHaveBeenCalledTimes(2);
    });
  });

  test("ignores old generation results and stale session-invalid failures", async () => {
    const oldSummary = deferred<PortalWalletSummary>();
    const oldLedger = deferred<{
      entries: PortalWalletLedgerEntry[];
      nextCursor: null;
    }>();
    const nextSummary = deferred<PortalWalletSummary>();
    const nextLedger = deferred<{
      entries: PortalWalletLedgerEntry[];
      nextCursor: null;
    }>();
    const client: PortalWalletClient = {
      getSummary: vi.fn(({ sessionRef }) => (
        sessionRef === "session_wallet_old"
          ? oldSummary.promise
          : nextSummary.promise
      )),
      listLedger: vi.fn(({ sessionRef }) => (
        sessionRef === "session_wallet_old"
          ? oldLedger.promise
          : nextLedger.promise
      ))
    };
    const onSessionInvalid = vi.fn();
    const { result, rerender } = renderHook(
      (props: { generation: number; sessionRef: string }) => (
        usePortalWalletReadModel({
          client,
          sessionRef: props.sessionRef,
          sessionGeneration: props.generation,
          loadLedger: true,
          onSessionInvalid
        })
      ),
      {
        initialProps: {
          generation: 1,
          sessionRef: "session_wallet_old"
        }
      }
    );

    rerender({
      generation: 2,
      sessionRef: "session_wallet_new"
    });
    await act(async () => {
      oldSummary.reject(
        new PortalWalletClientError("wallet_session_invalid", false)
      );
      oldLedger.resolve({ entries: [CREDIT_ENTRY], nextCursor: null });
      await Promise.allSettled([oldSummary.promise, oldLedger.promise]);
    });
    expect(onSessionInvalid).not.toHaveBeenCalled();
    expect(result.current.summary).toEqual({ phase: "loading" });
    expect(result.current.ledger).toEqual({ phase: "loading" });

    await act(async () => {
      nextSummary.resolve(ACTIVE_SUMMARY);
      nextLedger.resolve({ entries: [HELD_ENTRY], nextCursor: null });
      await Promise.all([nextSummary.promise, nextLedger.promise]);
    });
    expect(result.current.summary).toEqual({
      phase: "ready",
      value: ACTIVE_SUMMARY
    });
    expect(result.current.ledger).toEqual({
      phase: "ready",
      value: [HELD_ENTRY]
    });
  });

  test("does not let a stale generation rejection invoke the committed session callback", async () => {
    const staleSummary = deferred<PortalWalletSummary>();
    const currentSummary = deferred<PortalWalletSummary>();
    let summaryRequest = 0;
    const client: PortalWalletClient = {
      getSummary: vi.fn(() => {
        summaryRequest += 1;
        return (
          summaryRequest === 1
          ? staleSummary.promise
          : currentSummary.promise
        );
      }),
      listLedger: vi.fn(async () => ({ entries: [], nextCursor: null }))
    };
    const staleSessionInvalid = vi.fn();
    const currentSessionInvalid = vi.fn();
    const { result, rerender } = renderHook(
      (props: { generation: number; onSessionInvalid: () => void }) => (
        usePortalWalletReadModel({
          client,
          sessionRef: "session_wallet_same_ref",
          sessionGeneration: props.generation,
          loadLedger: false,
          onSessionInvalid: props.onSessionInvalid
        })
      ),
      {
        initialProps: { generation: 1, onSessionInvalid: staleSessionInvalid }
      }
    );

    rerender({ generation: 2, onSessionInvalid: currentSessionInvalid });
    await act(async () => {
      currentSummary.resolve(ACTIVE_SUMMARY);
      await currentSummary.promise;
    });
    expect(result.current.summary).toEqual({ phase: "ready", value: ACTIVE_SUMMARY });

    await act(async () => {
      staleSummary.reject(new PortalWalletClientError("wallet_session_invalid", false));
      await Promise.allSettled([staleSummary.promise]);
    });
    expect(result.current.summary).toEqual({ phase: "ready", value: ACTIVE_SUMMARY });
    expect(staleSessionInvalid).not.toHaveBeenCalled();
    expect(currentSessionInvalid).not.toHaveBeenCalled();
  });

  test("guards the exact load-more cursor and preserves current rows on cross-page duplicates", async () => {
    const cursor = {
      afterOccurredAt: CREDIT_ENTRY.occurredAt,
      afterEntryRef: CREDIT_ENTRY.entryRef
    };
    const pageTwo = deferred<{
      entries: PortalWalletLedgerEntry[];
      nextCursor: null;
    }>();
    const client: PortalWalletClient = {
      getSummary: vi.fn(async () => ACTIVE_SUMMARY),
      listLedger: vi.fn((input) => (
        "afterOccurredAt" in input
          ? pageTwo.promise
          : Promise.resolve({
              entries: [CREDIT_ENTRY],
              nextCursor: cursor
            })
      ))
    };
    const { result } = renderHook(() => usePortalWalletReadModel({
      client,
      sessionRef: "session_wallet_001",
      sessionGeneration: 1,
      loadLedger: true,
      onSessionInvalid: vi.fn()
    }));
    await waitFor(() => {
      expect(result.current.nextLedgerCursor).toEqual(cursor);
    });

    act(() => {
      result.current.loadMoreLedger();
      result.current.loadMoreLedger();
    });
    expect(client.listLedger).toHaveBeenCalledTimes(2);
    expect(client.listLedger).toHaveBeenLastCalledWith({
      sessionRef: "session_wallet_001",
      limit: 25,
      ...cursor
    });

    await act(async () => {
      pageTwo.resolve({
        entries: [CREDIT_ENTRY, HELD_ENTRY],
        nextCursor: null
      });
      await pageTwo.promise;
    });
    expect(result.current.ledger).toEqual({
      phase: "ready",
      value: [CREDIT_ENTRY]
    });
    expect(result.current.loadMoreLedgerError).toEqual({
      phase: "error",
      retryable: true
    });
    expect(result.current.nextLedgerCursor).toEqual(cursor);
  });

  test("appends a unique cursor-matched page and ignores it after Wallet closes", async () => {
    const cursor = {
      afterOccurredAt: CREDIT_ENTRY.occurredAt,
      afterEntryRef: CREDIT_ENTRY.entryRef
    };
    const successfulPage = deferred<{
      entries: PortalWalletLedgerEntry[];
      nextCursor: null;
    }>();
    const stalePage = deferred<{
      entries: PortalWalletLedgerEntry[];
      nextCursor: null;
    }>();
    let pageRequest = 0;
    const client: PortalWalletClient = {
      getSummary: vi.fn(async () => ACTIVE_SUMMARY),
      listLedger: vi.fn((input) => {
        if (!("afterOccurredAt" in input)) {
          return Promise.resolve({
            entries: [CREDIT_ENTRY],
            nextCursor: cursor
          });
        }
        pageRequest += 1;
        return pageRequest === 1
          ? successfulPage.promise
          : stalePage.promise;
      })
    };
    const { result, rerender } = renderHook(
      (loadLedger: boolean) => usePortalWalletReadModel({
        client,
        sessionRef: "session_wallet_001",
        sessionGeneration: 1,
        loadLedger,
        onSessionInvalid: vi.fn()
      }),
      { initialProps: true }
    );
    await waitFor(() => {
      expect(result.current.nextLedgerCursor).toEqual(cursor);
    });

    act(() => result.current.loadMoreLedger());
    await act(async () => {
      successfulPage.resolve({
        entries: [HELD_ENTRY],
        nextCursor: null
      });
      await successfulPage.promise;
    });
    expect(result.current.ledger).toEqual({
      phase: "ready",
      value: [CREDIT_ENTRY, HELD_ENTRY]
    });

    act(() => result.current.retryLedger());
    await waitFor(() => {
      expect(result.current.nextLedgerCursor).toEqual(cursor);
    });
    act(() => result.current.loadMoreLedger());
    rerender(false);
    await act(async () => {
      stalePage.resolve({
        entries: [HELD_ENTRY],
        nextCursor: null
      });
      await stalePage.promise;
    });
    expect(result.current.ledger).toEqual({
      phase: "unavailable",
      retryable: false
    });
  });
});
