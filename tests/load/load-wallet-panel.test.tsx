// Load-state audit, Phase 2 track A.
//
// Wallet panel rendering (src/features/user-portal/wallet/portal-wallet-panel.tsx)
// driven by the read model (use-portal-wallet-read-model.ts). The model is
// faked here so each phase can be rendered in isolation; the model hook
// itself is covered in load-wallet-read-model.test.tsx.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, test, vi } from "vitest";

import { PortalWalletPanel } from "../../src/features/user-portal/wallet/portal-wallet-panel";
import type { PortalWalletReadModel } from "../../src/features/user-portal/wallet/use-portal-wallet-read-model";
import type {
  PortalWalletLedgerEntry,
  PortalWalletSummary
} from "../../src/features/user-portal/wallet/api-contract";

const SUMMARY: PortalWalletSummary = {
  status: "active",
  version: 1,
  balances: { paidCoins: 100, bonusCoins: 0, rewardCoins: 0 },
  spendableUnits: 100,
  heldUnits: 0,
  pendingUnits: 0
};
const FROZEN_SUMMARY: PortalWalletSummary = {
  ...SUMMARY,
  status: "frozen",
  heldUnits: 5,
  spendableUnits: 95
};
const ENTRY: PortalWalletLedgerEntry = {
  entryRef: "entry_recent",
  category: "credit",
  coinType: "paid_coins",
  amountUnits: 100,
  availableDeltaUnits: null,
  pendingDeltaUnits: null,
  heldDeltaUnits: null,
  totalDeltaUnits: 100,
  relatedOrderRef: null,
  occurredAt: "2026-09-06T10:00:00.000Z"
};

function model(overrides: Partial<PortalWalletReadModel> = {}): PortalWalletReadModel {
  return {
    summary: { phase: "ready", value: SUMMARY },
    ledger: { phase: "ready", value: [ENTRY] },
    nextLedgerCursor: null,
    loadingMoreLedger: false,
    loadMoreLedgerError: null,
    summaryRefreshError: null,
    ledgerRefreshError: null,
    ledgerAutoRefreshPaused: false,
    retrySummary: vi.fn(),
    retryLedger: vi.fn(),
    refreshWallet: vi.fn(),
    loadMoreLedger: vi.fn(),
    ...overrides
  };
}

afterEach(cleanup);

describe("wallet panel load states", () => {
  test("loading: shows balance + activity loading states, no retry buttons", () => {
    render(<PortalWalletPanel locale="zh" model={model({
      summary: { phase: "loading" },
      ledger: { phase: "loading" }
    })} />);
    expect(screen.getByText("正在加载钱包余额…")).toBeInTheDocument();
    expect(screen.getByText("正在加载钱包流水…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /重试/ })).toBeNull();
  });

  test("success: shows spendable balance and the ledger entry", () => {
    render(<PortalWalletPanel locale="zh" model={model()} />);
    expect(screen.getByText("可用余额")).toBeInTheDocument();
    // "100" appears twice: spendable balance and purchased balance.
    expect(screen.getAllByText("100")).toHaveLength(2);
    expect(screen.queryByText(/正在加载/)).toBeNull();
  });

  test("success: non-active wallet status is shown (frozen)", () => {
    render(<PortalWalletPanel locale="zh" model={model({ summary: { phase: "ready", value: FROZEN_SUMMARY } })} />);
    expect(screen.getByText("已冻结")).toBeInTheDocument();
  });

  test("empty: not_created summary explains the wallet activates on first credit", () => {
    render(<PortalWalletPanel locale="zh" model={model({
      summary: {
        phase: "empty",
        value: {
          status: "not_created",
          version: 0,
          balances: { paidCoins: 0, bonusCoins: 0, rewardCoins: 0 },
          spendableUnits: 0,
          heldUnits: 0,
          pendingUnits: 0
        }
      }
    })} />);
    expect(screen.getByText("尚无 Coins 入账。首次充值到账后，钱包将自动启用。")).toBeInTheDocument();
  });

  test("empty: zero ledger entries shows the empty activity state", () => {
    render(<PortalWalletPanel locale="zh" model={model({ ledger: { phase: "empty", value: [] } })} />);
    expect(screen.getByText("暂无钱包流水。")).toBeInTheDocument();
  });

  test("error: failed summary shows the failure text and a retry button that calls retrySummary", () => {
    const retrySummary = vi.fn();
    render(<PortalWalletPanel locale="zh" model={model({
      summary: { phase: "error", retryable: true },
      retrySummary
    })} />);
    expect(screen.getByText("钱包余额加载失败。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试余额" }));
    expect(retrySummary).toHaveBeenCalledTimes(1);
  });

  test("error: unavailable summary shows the unavailable text (not the failure text)", () => {
    render(<PortalWalletPanel locale="zh" model={model({
      summary: { phase: "unavailable", retryable: true }
    })} />);
    expect(screen.getByText("钱包余额暂不可用。")).toBeInTheDocument();
    expect(screen.queryByText("钱包余额加载失败。")).toBeNull();
  });

  test("error: non-retryable summary failure shows NO retry button", () => {
    render(<PortalWalletPanel locale="zh" model={model({
      summary: { phase: "error", retryable: false }
    })} />);
    expect(screen.getByText("钱包余额加载失败。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重试余额" })).toBeNull();
  });

  test("error: failed ledger shows the failure text and a retry button that calls retryLedger", () => {
    const retryLedger = vi.fn();
    render(<PortalWalletPanel locale="zh" model={model({
      ledger: { phase: "error", retryable: true },
      retryLedger
    })} />);
    expect(screen.getByText("钱包流水加载失败。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试流水" }));
    expect(retryLedger).toHaveBeenCalledTimes(1);
  });

  test("recovery: refresh failure keeps the ready balance and shows a last-data notice + retry", () => {
    const retrySummary = vi.fn();
    render(<PortalWalletPanel locale="zh" model={model({
      summaryRefreshError: { phase: "unavailable", retryable: true },
      retrySummary
    })} />);
    expect(screen.getByText("可用余额")).toBeInTheDocument();
    expect(screen.getByText("余额更新失败，当前为上次数据。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试余额" }));
    expect(retrySummary).toHaveBeenCalledTimes(1);
  });

  test("load more: in the all-activity view the button calls loadMoreLedger", () => {
    const loadMoreLedger = vi.fn();
    render(<PortalWalletPanel locale="zh" model={model({
      nextLedgerCursor: { afterOccurredAt: ENTRY.occurredAt, afterEntryRef: ENTRY.entryRef },
      loadMoreLedger
    })} />);
    fireEvent.click(screen.getByRole("button", { name: "查看全部" }));
    fireEvent.click(screen.getByRole("button", { name: "加载更多流水" }));
    expect(loadMoreLedger).toHaveBeenCalledTimes(1);
  });

  test("load more: while loading more, the button is busy and disabled", () => {
    render(<PortalWalletPanel locale="zh" model={model({
      nextLedgerCursor: { afterOccurredAt: ENTRY.occurredAt, afterEntryRef: ENTRY.entryRef },
      loadingMoreLedger: true
    })} />);
    fireEvent.click(screen.getByRole("button", { name: "查看全部" }));
    const button = screen.getByRole("button", { name: "正在加载更多流水…" });
    expect(button).toBeDisabled();
  });

  test("load more: a failed page keeps the loaded rows and offers a retry that calls loadMoreLedger", () => {
    const loadMoreLedger = vi.fn();
    render(<PortalWalletPanel locale="zh" model={model({
      loadMoreLedgerError: { phase: "error", retryable: true },
      loadMoreLedger
    })} />);
    // The balance card is present in the overview; the all-activity view
    // unmounts it and shows only the ledger, so assert it before switching.
    expect(screen.getByText("可用余额")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "查看全部" }));
    expect(screen.getByText("更多钱包流水加载失败，当前已加载流水仍会保留。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试加载更多流水" }));
    expect(loadMoreLedger).toHaveBeenCalledTimes(1);
  });
});
