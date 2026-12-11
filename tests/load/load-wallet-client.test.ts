// Load-state audit, Phase 2 track A.
//
// Wallet read client (src/features/user-portal/wallet/wallet-client.ts):
// unlike the generic portal HTTP layer (user-portal-http.ts jsonRequest,
// which bounds ONLY 8 auth paths), this client carries its OWN 15 s
// AbortController deadline (WALLET_READ_TIMEOUT_MS) covering headers AND
// body. These tests pin that behaviour, plus success / empty / malformed /
// error-code mapping and the (absence of) request de-duplication at this
// layer — the single-flight guard lives one layer up, in
// use-portal-wallet-read-model.ts, and is tested there.
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  createPortalWalletClient,
  PortalWalletClientError
} from "../../src/features/user-portal/wallet/wallet-client";

const SESSION = "session_alpha";

const ACTIVE_SUMMARY = {
  status: "active",
  version: 3,
  balances: { paidCoins: 20, bonusCoins: 4, rewardCoins: 1 },
  spendableUnits: 25,
  heldUnits: 2,
  pendingUnits: 0
};

const NOT_CREATED_SUMMARY = {
  status: "not_created",
  version: 0,
  balances: { paidCoins: 0, bonusCoins: 0, rewardCoins: 0 },
  spendableUnits: 0,
  heldUnits: 0,
  pendingUnits: 0
};

const LEDGER_ENTRIES = [
  {
    entryRef: "entry_credit_007",
    category: "credit",
    coinType: "paid_coins",
    amountUnits: 5,
    availableDeltaUnits: null,
    pendingDeltaUnits: null,
    heldDeltaUnits: null,
    totalDeltaUnits: 5,
    relatedOrderRef: null,
    occurredAt: "2026-07-27T12:07:00.000Z"
  },
  {
    entryRef: "entry_pending_available_006",
    category: "pending_to_available",
    coinType: "bonus_coins",
    amountUnits: 5,
    availableDeltaUnits: 5,
    pendingDeltaUnits: -5,
    heldDeltaUnits: 0,
    totalDeltaUnits: 0,
    relatedOrderRef: "order_wallet_006",
    occurredAt: "2026-07-27T12:06:00.000Z"
  }
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function clientWith(fetchFn: typeof fetch) {
  return createPortalWalletClient({ fetchFn });
}

/** A fetch that hangs until its AbortSignal fires, like a real hung request. */
function hangingFetch() {
  const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("The operation was aborted.", "AbortError"));
      });
    });
  });
  return fetchFn;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("wallet read client load states", () => {
  test("success: summary resolves to the active projection", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse({ wallet: ACTIVE_SUMMARY })));
    await expect(client.getSummary({ sessionRef: SESSION })).resolves.toEqual(ACTIVE_SUMMARY);
  });

  test("success: ledger page resolves entries in strict newest-first order", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse({ entries: LEDGER_ENTRIES, nextCursor: null })));
    const page = await client.listLedger({ sessionRef: SESSION, limit: 25 });
    expect(page.entries).toHaveLength(2);
    expect(page.entries[0].entryRef).toBe("entry_credit_007");
    expect(page.nextCursor).toBeNull();
  });

  test("empty: not_created wallet is a valid empty state, not an error", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse({ wallet: NOT_CREATED_SUMMARY })));
    await expect(client.getSummary({ sessionRef: SESSION })).resolves.toEqual(NOT_CREATED_SUMMARY);
  });

  test("empty: ledger with zero entries resolves to an empty page", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse({ entries: [], nextCursor: null })));
    await expect(client.listLedger({ sessionRef: SESSION, limit: 25 })).resolves.toEqual({
      entries: [],
      nextCursor: null
    });
  });

  test("malformed: summary whose balances do not add up to spendableUnits is rejected", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse({
      wallet: { ...ACTIVE_SUMMARY, spendableUnits: 26 }
    })));
    await expect(client.getSummary({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "wallet_request_failed", retryable: true });
  });

  test("malformed: extra field on the wallet object is rejected (exact-shape projection)", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse({
      wallet: { ...ACTIVE_SUMMARY, unexpected: true }
    })));
    await expect(client.getSummary({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "wallet_request_failed" });
  });

  test("malformed: ledger entries out of newest-first order are rejected", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse({
      entries: [...LEDGER_ENTRIES].reverse(),
      nextCursor: null
    })));
    await expect(client.listLedger({ sessionRef: SESSION, limit: 25 }))
      .rejects.toMatchObject({ code: "wallet_request_failed" });
  });

  test("malformed: duplicate ledger entryRef is rejected", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse({
      entries: [LEDGER_ENTRIES[0], { ...LEDGER_ENTRIES[1], entryRef: LEDGER_ENTRIES[0].entryRef }],
      nextCursor: null
    })));
    await expect(client.listLedger({ sessionRef: SESSION, limit: 25 }))
      .rejects.toMatchObject({ code: "wallet_request_failed" });
  });

  test("malformed: non-JSON body is rejected as a failed request", async () => {
    const client = clientWith(vi.fn(async () => new Response("not json {{", { status: 200 })));
    await expect(client.getSummary({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "wallet_request_failed" });
  });

  test("error: structured 503 maps to wallet_unavailable, retryable", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse(
      { error: { code: "wallet_unavailable", retryable: true } },
      503
    )));
    await expect(client.getSummary({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "wallet_unavailable", retryable: true });
  });

  test("error: structured 400 maps to wallet_request_invalid, NOT retryable", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse(
      { error: { code: "wallet_request_invalid", retryable: false } },
      400
    )));
    await expect(client.getSummary({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "wallet_request_invalid", retryable: false });
  });

  test("error: legacy 401 Unauthorized body maps to wallet_unavailable, retryable", async () => {
    const client = clientWith(vi.fn(async () => jsonResponse({ error: "Unauthorized" }, 401)));
    await expect(client.getSummary({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "wallet_unavailable", retryable: true });
  });

  test("error: transport failure (fetch rejects) maps to retryable request failure", async () => {
    const client = clientWith(vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }));
    await expect(client.getSummary({ sessionRef: SESSION }))
      .rejects.toMatchObject({ code: "wallet_request_failed", retryable: true });
    expect.assertions(1);
  });

  test("timeout: a hung summary read aborts at 15 s and rejects retryable", async () => {
    vi.useFakeTimers();
    const fetchFn = hangingFetch();
    const client = clientWith(fetchFn);
    const pending = client.getSummary({ sessionRef: SESSION });
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(14_999);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).rejects.toMatchObject({
      code: "wallet_request_failed",
      retryable: true
    });
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal?.aborted).toBe(true);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  test("timeout: a hung ledger read also aborts at 15 s", async () => {
    vi.useFakeTimers();
    const fetchFn = hangingFetch();
    const client = clientWith(fetchFn);
    const pending = client.listLedger({ sessionRef: SESSION, limit: 25 });
    const assertion = expect(pending).rejects.toBeInstanceOf(PortalWalletClientError);
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
  });

  test("duplicate requests: the client has NO in-flight merge — two concurrent reads fetch twice", async () => {
    // Honest behaviour pin: de-duplication lives in the read-model hook,
    // not here. If a future change adds merging, this test must be updated
    // deliberately, not silently passed.
    let resolveFetch!: (value: Response) => void;
    const fetchFn = vi.fn<typeof fetch>(async () => new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    }));
    const client = clientWith(fetchFn);
    const first = client.getSummary({ sessionRef: SESSION });
    const second = client.getSummary({ sessionRef: SESSION });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    resolveFetch(jsonResponse({ wallet: ACTIVE_SUMMARY }));
    // The single deferred resolver only settles the latest promise; the
    // first call's promise stays pending, which is itself proof the two
    // calls were independent fetches rather than one shared flight.
    await expect(second).resolves.toEqual(ACTIVE_SUMMARY);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    void first;
  });
});
