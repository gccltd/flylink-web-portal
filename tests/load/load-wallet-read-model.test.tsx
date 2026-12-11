// Load-state audit, Phase 2 track A.
//
// Wallet read model (src/features/user-portal/wallet/use-portal-wallet-read-model.ts):
// the hook that owns the wallet view's load states — phases loading /
// ready / empty / unavailable / error, retry, single-flight de-dup,
// 30 s auto-refresh (paused when hidden/offline), 5 s event throttle,
// load-more guard. Rendered through PortalWalletPanel (tested separately).
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { usePortalWalletReadModel } from "../../src/features/user-portal/wallet/use-portal-wallet-read-model";
import type { UsePortalWalletReadModelInput } from "../../src/features/user-portal/wallet/use-portal-wallet-read-model";
import type {
  PortalWalletClient,
  PortalWalletLedgerEntry,
  PortalWalletSummary
} from "../../src/features/user-portal/wallet/api-contract";
import { PortalWalletClientError } from "../../src/features/user-portal/wallet/wallet-client";

const SUMMARY: PortalWalletSummary = {
  status: "active",
  version: 1,
  balances: { paidCoins: 100, bonusCoins: 0, rewardCoins: 0 },
  spendableUnits: 100,
  heldUnits: 0,
  pendingUnits: 0
};
const NOT_CREATED: PortalWalletSummary = {
  status: "not_created",
  version: 0,
  balances: { paidCoins: 0, bonusCoins: 0, rewardCoins: 0 },
  spendableUnits: 0,
  heldUnits: 0,
  pendingUnits: 0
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
const OLDER_ENTRY: PortalWalletLedgerEntry = {
  entryRef: "entry_older",
  category: "credit",
  coinType: "paid_coins",
  amountUnits: 50,
  availableDeltaUnits: null,
  pendingDeltaUnits: null,
  heldDeltaUnits: null,
  totalDeltaUnits: 50,
  relatedOrderRef: null,
  occurredAt: "2026-09-05T10:00:00.000Z"
};
const PAGE = { entries: [ENTRY], nextCursor: null };
const PAGE_WITH_CURSOR = {
  entries: [ENTRY],
  nextCursor: { afterOccurredAt: ENTRY.occurredAt, afterEntryRef: ENTRY.entryRef }
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function mockClient() {
  return {
    getSummary: vi.fn(async () => SUMMARY),
    listLedger: vi.fn(async () => PAGE)
  } as unknown as PortalWalletClient & {
    getSummary: ReturnType<typeof vi.fn>;
    listLedger: ReturnType<typeof vi.fn>;
  };
}

function input(
  readClient: PortalWalletClient | null,
  overrides: Partial<UsePortalWalletReadModelInput> = {}
): UsePortalWalletReadModelInput {
  return {
    client: readClient,
    sessionRef: "session_local",
    sessionGeneration: 1,
    loadLedger: true,
    onSessionInvalid: vi.fn(),
    ...overrides
  };
}

async function flush() {
  await act(async () => { await Promise.resolve(); });
}

let visibility = "visible";
let online = true;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-06T12:00:00.000Z"));
  visibility = "visible";
  online = true;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility as DocumentVisibilityState);
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("initial: summary and ledger both start in loading phase", async () => {
  const reads = mockClient();
  const summaryGate = deferred<PortalWalletSummary>();
  const ledgerGate = deferred<typeof PAGE>();
  reads.getSummary.mockImplementationOnce(() => summaryGate.promise);
  reads.listLedger.mockImplementationOnce(() => ledgerGate.promise);
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  expect(result.current.summary).toEqual({ phase: "loading" });
  expect(result.current.ledger).toEqual({ phase: "loading" });
  await act(async () => {
    summaryGate.resolve(SUMMARY);
    ledgerGate.resolve(PAGE);
  });
  expect(result.current.summary).toEqual({ phase: "ready", value: SUMMARY });
  expect(result.current.ledger).toEqual({ phase: "ready", value: PAGE.entries });
});

test("success: active summary is ready, ledger entries are ready", async () => {
  const reads = mockClient();
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(result.current.summary).toEqual({ phase: "ready", value: SUMMARY });
  expect(result.current.ledger).toEqual({ phase: "ready", value: [ENTRY] });
  expect(result.current.nextLedgerCursor).toBeNull();
});

test("empty: not_created summary maps to empty, empty ledger maps to empty", async () => {
  const reads = mockClient();
  reads.getSummary.mockResolvedValue(NOT_CREATED);
  reads.listLedger.mockResolvedValue({ entries: [], nextCursor: null });
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(result.current.summary).toEqual({ phase: "empty", value: NOT_CREATED });
  expect(result.current.ledger).toEqual({ phase: "empty", value: [] });
});

test("error: wallet_unavailable maps to unavailable + retryable", async () => {
  const reads = mockClient();
  reads.getSummary.mockRejectedValue(new PortalWalletClientError("wallet_unavailable", true));
  reads.listLedger.mockRejectedValue(new PortalWalletClientError("wallet_unavailable", true));
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(result.current.summary).toEqual({ phase: "unavailable", retryable: true });
  expect(result.current.ledger).toEqual({ phase: "unavailable", retryable: true });
});

test("error: unknown failure maps to error + retryable", async () => {
  const reads = mockClient();
  reads.getSummary.mockRejectedValue(new Error("boom"));
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(result.current.summary).toEqual({ phase: "error", retryable: true });
});

test("error: wallet_request_invalid maps to error + NOT retryable", async () => {
  const reads = mockClient();
  reads.getSummary.mockRejectedValue(new PortalWalletClientError("wallet_request_invalid", false));
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(result.current.summary).toEqual({ phase: "error", retryable: false });
});

test("retry: after an error, retrySummary re-fetches and recovers to ready", async () => {
  const reads = mockClient();
  reads.getSummary
    .mockRejectedValueOnce(new PortalWalletClientError("wallet_unavailable", true))
    .mockResolvedValue(SUMMARY);
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(result.current.summary.phase).toBe("unavailable");
  act(() => { result.current.retrySummary(); });
  await flush();
  expect(reads.getSummary).toHaveBeenCalledTimes(2);
  expect(result.current.summary).toEqual({ phase: "ready", value: SUMMARY });
});

test("retry: after an error, retryLedger re-fetches and recovers to ready", async () => {
  const reads = mockClient();
  reads.listLedger
    .mockRejectedValueOnce(new PortalWalletClientError("wallet_request_failed", true))
    .mockResolvedValue(PAGE);
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(result.current.ledger.phase).toBe("error");
  act(() => { result.current.retryLedger(); });
  await flush();
  expect(reads.listLedger).toHaveBeenCalledTimes(2);
  expect(result.current.ledger).toEqual({ phase: "ready", value: [ENTRY] });
});

test("recovery: a refresh failure keeps the ready value and surfaces a refresh error", async () => {
  const reads = mockClient();
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(result.current.summary.phase).toBe("ready");
  reads.getSummary.mockRejectedValueOnce(new PortalWalletClientError("wallet_unavailable", true));
  act(() => { result.current.refreshWallet(); });
  await flush();
  // Value is preserved; the failure is reported as a refresh error so the
  // panel can show "last data" instead of blanking the wallet.
  expect(result.current.summary).toEqual({ phase: "ready", value: SUMMARY });
  expect(result.current.summaryRefreshError).toEqual({ phase: "unavailable", retryable: true });
});

test("session invalid: wallet_session_invalid calls onSessionInvalid", async () => {
  const reads = mockClient();
  reads.getSummary.mockRejectedValue(new PortalWalletClientError("wallet_session_invalid", false));
  const onSessionInvalid = vi.fn();
  renderHook(() => usePortalWalletReadModel(input(reads, { onSessionInvalid })));
  await flush();
  expect(onSessionInvalid).toHaveBeenCalledTimes(1);
});

test("duplicate guard: refresh during an in-flight read reuses the flight and queues exactly one successor", async () => {
  const reads = mockClient();
  const firstSummary = deferred<PortalWalletSummary>();
  const firstLedger = deferred<typeof PAGE>();
  reads.getSummary.mockImplementationOnce(() => firstSummary.promise);
  reads.listLedger.mockImplementationOnce(() => firstLedger.promise);
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(reads.getSummary).toHaveBeenCalledTimes(1);
  // Refresh while the first read is still in flight: no second fetch yet.
  act(() => { result.current.refreshWallet(); });
  await flush();
  expect(reads.getSummary).toHaveBeenCalledTimes(1);
  expect(reads.listLedger).toHaveBeenCalledTimes(1);
  // Settling the flight runs the single queued successor, not two.
  reads.getSummary.mockResolvedValue(SUMMARY);
  reads.listLedger.mockResolvedValue(PAGE);
  await act(async () => {
    firstSummary.resolve(SUMMARY);
    firstLedger.resolve(PAGE);
  });
  expect(reads.getSummary).toHaveBeenCalledTimes(2);
  expect(reads.listLedger).toHaveBeenCalledTimes(2);
  expect(result.current.summary).toEqual({ phase: "ready", value: SUMMARY });
});

test("load more: a second loadMoreLedger for the same cursor issues no second page fetch", async () => {
  const reads = mockClient();
  reads.listLedger.mockResolvedValue(PAGE_WITH_CURSOR);
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(result.current.nextLedgerCursor).toEqual(PAGE_WITH_CURSOR.nextCursor);
  reads.listLedger.mockResolvedValue({ entries: [OLDER_ENTRY], nextCursor: null });
  act(() => {
    result.current.loadMoreLedger();
    result.current.loadMoreLedger();
  });
  expect(reads.listLedger).toHaveBeenCalledTimes(2); // 1 first page + 1 load-more
  expect(result.current.loadingMoreLedger).toBe(true);
  await flush();
  expect(result.current.ledger).toEqual({ phase: "ready", value: [ENTRY, OLDER_ENTRY] });
  expect(result.current.nextLedgerCursor).toBeNull();
  expect(result.current.loadingMoreLedger).toBe(false);
});

test("load more: a failing page keeps the loaded rows and reports a retryable page error", async () => {
  const reads = mockClient();
  reads.listLedger.mockResolvedValue(PAGE_WITH_CURSOR);
  const { result } = renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  reads.listLedger.mockRejectedValueOnce(new PortalWalletClientError("wallet_request_failed", true));
  act(() => { result.current.loadMoreLedger(); });
  await flush();
  expect(result.current.ledger).toEqual({ phase: "ready", value: [ENTRY] });
  expect(result.current.loadMoreLedgerError).toEqual({ phase: "error", retryable: true });
  expect(result.current.loadingMoreLedger).toBe(false);
});

test("auto-refresh: hidden document pauses the 30 s refresh", async () => {
  const reads = mockClient();
  renderHook(() => usePortalWalletReadModel(input(reads)));
  await flush();
  expect(reads.getSummary).toHaveBeenCalledTimes(1);
  visibility = "hidden";
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(reads.getSummary).toHaveBeenCalledTimes(1);
  visibility = "visible";
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(reads.getSummary).toHaveBeenCalledTimes(2);
});

test("inactive: no client/session reports unavailable + NOT retryable (never loading)", async () => {
  const { result } = renderHook(() => usePortalWalletReadModel(input(null, { sessionRef: null })));
  await flush();
  expect(result.current.summary).toEqual({ phase: "unavailable", retryable: false });
  expect(result.current.ledger).toEqual({ phase: "unavailable", retryable: false });
});
