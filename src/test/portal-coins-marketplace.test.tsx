import { createElement } from "react";
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  PortalCoinCommerceClient,
  PortalCoinOffer,
  PortalCoinOrder,
  PortalCoinQuote
} from "../features/user-portal/commerce";
import {
  PORTAL_COIN_ORDER_STORAGE_KEY,
  PortalCoinCommerceClientError
} from "../features/user-portal/commerce";
import { createLocalUserPortalClient } from "../features/user-portal/user-portal-preview-client";
import type { PortalSession, UserPortalClient } from "../features/user-portal/user-portal-client";
import { UserPortalPage } from "../features/user-portal/user-portal-page";
import { DashboardMarketplaceCard } from "../features/user-portal/portal-commerce-panels";
import { MarketplacePanel } from "../features/user-portal/portal-marketplace-panel";
import { formatPortalDateTime } from "../features/user-portal/portal-commerce-presentation";
import type { PortalPlanSwitchState } from "../features/user-portal/commerce/api-contract";
import type {
  PortalWalletClient,
  PortalWalletSummary
} from "../features/user-portal/wallet";

const commerceCssPath = resolve(
  process.cwd(),
  "src/styles/portal-static-preserve/user-portal-commerce.css"
);

function readCommerceCss(): string {
  return readFileSync(commerceCssPath, "utf8").replace(/\r\n?/g, "\n");
}

const session: PortalSession = {
  status: "authenticated_preview",
  sessionRef: "portal_session_marketplace",
  userRef: "user_marketplace",
  displayName: "Marketplace user",
  authMode: "password",
  registeredAt: "2026-07-27T00:00:00.000Z",
  safety: {
    noAdminApi: true,
    noPublicAuthActivated: true,
    noRawPasswordReturned: true
  }
};

const planOffer: PortalCoinOffer = {
  offerRef: "offer_plan_basic",
  offerVersionRef: "offer_version_plan_basic",
  category: "plan",
  title: { zh: "服务端基础套餐", en: "Server basic plan" },
  summary: { zh: "服务端套餐说明", en: "Server plan summary" },
  importantNotices: {
    zh: ["按订单状态交付"],
    en: ["Delivery follows the Order state"]
  },
  baseCoinUnits: 42,
  referencePrice: { currency: "CNY", amountMinor: 1567 },
  acceptedCoinTypes: ["paid_coins", "reward_coins"],
  delivery: {
    kind: "subscription_plan",
    durationDays: 30,
    monthlyTrafficGb: 100,
    trafficGb: null,
    neverExpires: false,
    discountBasisPoints: 0
  }
};

const dataPackOffer: PortalCoinOffer = {
  offerRef: "offer_data_pack",
  offerVersionRef: "offer_version_data_pack",
  category: "data_pack",
  title: { zh: "服务端流量包", en: "Server data pack" },
  summary: { zh: "服务端流量包说明", en: "Server data-pack summary" },
  importantNotices: {
    zh: ["以订单交付结果为准"],
    en: ["The Order delivery result is authoritative"]
  },
  baseCoinUnits: 30,
  referencePrice: { currency: "CNY", amountMinor: 990 },
  acceptedCoinTypes: ["paid_coins"],
  delivery: {
    kind: "data_pack",
    durationDays: null,
    monthlyTrafficGb: null,
    trafficGb: 50,
    neverExpires: true,
    discountBasisPoints: null
  }
};

const availableQuote: PortalCoinQuote = {
  quoteRef: "quote_plan_basic",
  offer: planOffer,
  amountUnits: 42,
  appliedDiscountBasisPoints: 0,
  purchaseAvailability: "available",
  shortfallUnits: 0,
  allocation: [
    { coinType: "paid_coins", amountUnits: 40 },
    { coinType: "reward_coins", amountUnits: 2 }
  ],
  balances: {
    before: {
      bonusCoins: 0,
      paidCoins: 50,
      rewardCoins: 2,
      heldCoins: 0
    },
    after: {
      bonusCoins: 0,
      paidCoins: 10,
      rewardCoins: 0,
      heldCoins: 42
    }
  },
  expiresAt: "2026-07-27T20:00:00.000Z"
};

const insufficientQuote: PortalCoinQuote = {
  ...availableQuote,
  quoteRef: "quote_plan_insufficient",
  amountUnits: 15,
  purchaseAvailability: "insufficient_balance",
  shortfallUnits: 5,
  allocation: [],
  balances: {
    before: {
      bonusCoins: 0,
      paidCoins: 10,
      rewardCoins: 0,
      heldCoins: 0
    },
    after: {
      bonusCoins: 0,
      paidCoins: 10,
      rewardCoins: 0,
      heldCoins: 0
    }
  }
};

const heldOrder: PortalCoinOrder = {
  orderRef: "order_plan_basic",
  offer: planOffer,
  amountUnits: 42,
  allocation: availableQuote.allocation,
  paymentStatus: "held",
  cancelUntil: "2026-07-27T20:05:00.000Z",
  fulfillment: { status: "not_requested", safeCode: null },
  createdAt: "2026-07-27T19:55:00.000Z",
  updatedAt: "2026-07-27T19:55:00.000Z"
};

const cancelledOrder: PortalCoinOrder = {
  ...heldOrder,
  paymentStatus: "cancelled",
  updatedAt: "2026-07-27T19:56:00.000Z"
};

const deliveredOrder: PortalCoinOrder = {
  ...heldOrder,
  paymentStatus: "captured",
  fulfillment: { status: "delivered", safeCode: null },
  updatedAt: "2026-07-27T19:57:00.000Z"
};

function walletSummary(
  spendableUnits: number,
  heldUnits: number
): PortalWalletSummary {
  return {
    status: "active",
    version: heldUnits === 0 ? 1 : 2,
    balances: {
      paidCoins: spendableUnits,
      bonusCoins: 0,
      rewardCoins: 0
    },
    spendableUnits,
    heldUnits,
    pendingUnits: 0
  };
}

function deferred<T>() {
  let resolvePromise!: (value: T) => void;
  let rejectPromise!: (reason: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return {
    promise,
    resolve: resolvePromise,
    reject: rejectPromise
  };
}

const switchBasic: PortalCoinOffer = {
  ...planOffer,
  offerRef: "offer_switch_basic",
  offerVersionRef: "offer_version_switch_basic",
  title: { zh: "基础月卡", en: "Basic monthly" },
  baseCoinUnits: 20,
  delivery: { ...planOffer.delivery, monthlyTrafficGb: 50 }
};
const switchPlus: PortalCoinOffer = {
  ...planOffer,
  offerRef: "offer_switch_plus",
  offerVersionRef: "offer_version_switch_plus",
  title: { zh: "进阶月卡", en: "Plus monthly" },
  baseCoinUnits: 30
};
const switchExpiry = "2026-10-27T08:00:00.000Z";

function switchState(
  current = switchBasic,
  pending = false,
  validUntil = switchExpiry
): PortalPlanSwitchState {
  return {
    current: { offerRef: current.offerRef, validUntil },
    pendingSwitch: pending
      ? { toOfferRef: switchBasic.offerRef, effectiveAt: switchExpiry }
      : null,
    offers: [switchBasic, switchPlus].map((offer) => ({
      offerRef: offer.offerRef,
      action: offer.offerRef === current.offerRef ? "current_renew"
        : offer === switchPlus ? "upgrade" : "downgrade",
      chargeUnits: offer === current ? (pending ? 10 : offer.baseCoinUnits)
        : offer === switchPlus ? 5 : 20,
      creditUnits: pending && offer === current ? 20 : 0,
      effectiveAt: offer === switchBasic && current === switchPlus ? switchExpiry : null,
      reasonCode: null
    }))
  };
}

function switchQuote(offer = switchPlus, amount = 5): PortalCoinQuote {
  return {
    ...availableQuote,
    offer,
    amountUnits: amount,
    allocation: [{ coinType: "paid_coins", amountUnits: amount }],
    planSwitch: {
      kind: offer === switchBasic ? "downgrade_scheduled" : amount === 10 ? "renewal" : "upgrade_inplace",
      creditUnits: amount === 10 ? 20 : 0,
      chargeUnits: amount,
      effectiveAt: offer === switchBasic ? switchExpiry : null,
      cancelsPendingDowngrade: amount === 10
    }
  };
}

function switchOrder(quote = switchQuote(), orderRef = "order_switch_upgrade"): PortalCoinOrder {
  return {
    ...heldOrder, orderRef, offer: quote.offer, amountUnits: quote.amountUnits,
    allocation: quote.allocation, planSwitch: quote.planSwitch
  };
}

function switchClient(overrides: Partial<PortalCoinCommerceClient> = {}) {
  return commerceClient({
    listOffers: vi.fn(async () => [switchBasic, switchPlus]),
    getOffer: vi.fn(async ({ offerRef }) => offerRef === switchBasic.offerRef ? switchBasic : switchPlus),
    readPlanSwitchState: vi.fn(async () => switchState()),
    previewCheckout: vi.fn(async () => switchQuote()),
    createOrder: vi.fn(async () => switchOrder()),
    ...overrides
  });
}

function usePendingSwitchClock(beforeDue = 1000) {
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"]
  });
  vi.setSystemTime(Date.parse(switchExpiry) - beforeDue);
}

async function settleSwitchRead() {
  await act(async () => {
    for (let step = 0; step < 8; step += 1) await Promise.resolve();
  });
}

async function advanceSwitchClock(milliseconds: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
}

async function confirmSwitch(offer = switchPlus, amount = 5) {
  const card = (await screen.findByRole("heading", { name: offer.title.en })).closest("article")!;
  fireEvent.click(within(card).getByRole("button"));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: `Confirm payment of ${amount} Coins` }));
  await within(dialog).findByRole("button", { name: "Refresh Order" });
  return dialog;
}

function cssRuleBlock(css: string, selector: string) {
  const escapedSelector = selector.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );
  const match = css.match(new RegExp(
    `(?:^|})\\s*${escapedSelector}\\s*\\{([^{}]*)\\}`
  ));
  if (!match) {
    throw new Error(`missing CSS rule: ${selector}`);
  }
  return match[1];
}

function commerceClient(
  overrides: Partial<PortalCoinCommerceClient> = {}
): PortalCoinCommerceClient {
  return {
    listOffers: vi.fn(async () => [planOffer, dataPackOffer]),
    listOrders: vi.fn(async () => ({ orders: [], nextCursor: null })),
    getOffer: vi.fn(async ({ offerRef }) => (
      offerRef === dataPackOffer.offerRef ? dataPackOffer : planOffer
    )),
    previewCheckout: vi.fn(),
    createOrder: vi.fn(),
    getOrder: vi.fn(),
    getDataPackDelivery: vi.fn(),
    rotateDataPackDelivery: vi.fn(),
    cancelOrder: vi.fn(),
    ...overrides
  };
}

function portalClientWithCommerce(
  commerce: PortalCoinCommerceClient
): UserPortalClient {
  return {
    ...createLocalUserPortalClient(),
    commerce
  };
}

async function openMarketplace(client: UserPortalClient) {
  render(createElement(UserPortalPage, {
    initialSession: session,
    portalClient: client
  }));
  const navigation = await screen.findByRole("navigation", {
    name: "用户中心导航"
  });
  fireEvent.click(within(navigation).getByRole("button", { name: "套餐商城" }));
}

async function loginAndOpenMarketplace(client: UserPortalClient) {
  render(createElement(UserPortalPage, { portalClient: client }));
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "登录" })).not.toBeDisabled();
  });
  const challenge = screen.getByLabelText("安全验证") as HTMLInputElement;
  const prompt = document.querySelector(".portal-login-challenge-prompt")?.textContent ?? "";
  const match = prompt.match(
    /^(\d+)\s+\+\s+(\d+)\s+=\s+\?$/
  );
  if (!match) {
    throw new Error("unexpected local human-challenge prompt");
  }
  fireEvent.change(screen.getByLabelText("电子邮箱"), {
    target: { value: "user_marketplace" }
  });
  fireEvent.change(screen.getByLabelText("密码"), {
    target: { value: "user-password" }
  });
  fireEvent.change(challenge, {
    target: { value: String(Number(match[1]) + Number(match[2])) }
  });
  fireEvent.click(screen.getByRole("button", { name: "登录" }));
  const navigation = await screen.findByRole("navigation", {
    name: "用户中心导航"
  });
  fireEvent.click(within(navigation).getByRole("button", { name: "套餐商城" }));
}

async function clickAccountLogout() {
  await screen.findByRole("navigation", { name: "用户中心导航" });
  fireEvent.click(screen.getByRole("button", { name: "账户菜单" }));
  const menu = await screen.findByRole("menu", { name: "账户菜单" });
  fireEvent.click(within(menu).getByRole("menuitem", { name: "退出登录" }));
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("Portal server-backed Marketplace", () => {
  test("refreshes plan state on delayed fulfillment, not capture alone, without leaving Marketplace", async () => {
    const held = switchOrder();
    const pending: PortalCoinOrder = {
      ...held, paymentStatus: "captured", fulfillment: { status: "pending", safeCode: null }
    };
    const delivered: PortalCoinOrder = {
      ...pending, fulfillment: { status: "delivered", safeCode: null }
    };
    const readPlanSwitchState = vi.fn()
      .mockResolvedValueOnce(switchState())
      .mockResolvedValue(switchState(switchPlus));
    const commerce = switchClient({
      readPlanSwitchState,
      getOrder: vi.fn().mockResolvedValueOnce(pending).mockResolvedValue(delivered)
    });
    render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await screen.findByRole("button", { name: "Upgrade, pay 5 Coins: Plus monthly" });
    const dialog = await confirmSwitch();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Refresh Order" })));
    expect(readPlanSwitchState).toHaveBeenCalledTimes(1);
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Refresh Order" })));
    await waitFor(() => expect(readPlanSwitchState).toHaveBeenCalledTimes(2));
    // Repeated terminal GETs must not invalidate the same completed order again.
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Refresh Order" })));
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Refresh Order" })));
    expect(readPlanSwitchState).toHaveBeenCalledTimes(2);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(await screen.findByRole("button", { name: "Renew: Plus monthly" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Downgrade \(.*Basic monthly/ })).toBeInTheDocument();
    expect(commerce.createOrder).toHaveBeenCalledTimes(1);
  });

  test("refreshes the pending downgrade banner and removes it after credited renewal in place", async () => {
    // Pin Date just before the pending switch effectiveAt so the banner is
    // not treated as overdue; timers stay real for findBy/waitFor polling.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(switchExpiry) - 1000);
    const downgradeQuote = switchQuote(switchBasic, 20);
    const renewalQuote = switchQuote(switchPlus, 10);
    const downgrade = switchOrder(downgradeQuote, "order_switch_downgrade");
    const renewal = switchOrder(renewalQuote, "order_switch_renewal");
    const renewedUntil = "2026-11-26T08:00:00.000Z";
    const readPlanSwitchState = vi.fn()
      .mockResolvedValueOnce(switchState(switchPlus))
      .mockResolvedValueOnce(switchState(switchPlus, true))
      .mockResolvedValue(switchState(switchPlus, false, renewedUntil));
    const commerce = switchClient({
      readPlanSwitchState,
      previewCheckout: vi.fn().mockResolvedValueOnce(downgradeQuote).mockResolvedValue(renewalQuote),
      createOrder: vi.fn().mockResolvedValueOnce(downgrade).mockResolvedValue(renewal),
      getOrder: vi.fn(async ({ orderRef }): Promise<PortalCoinOrder> => ({
        ...(orderRef === downgrade.orderRef ? downgrade : renewal),
        paymentStatus: "captured", fulfillment: { status: "delivered", safeCode: null }
      }))
    });
    render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await screen.findByRole("button", { name: /Downgrade \(.*Basic monthly/ });
    const firstDialog = await confirmSwitch(switchBasic, 20);
    await act(async () => fireEvent.click(within(firstDialog).getByRole("button", { name: "Refresh Order" })));
    await waitFor(() => expect(readPlanSwitchState).toHaveBeenCalledTimes(2));
    fireEvent.click(within(firstDialog).getByRole("button", { name: "Close" }));
    expect(await screen.findByText(/Pending downgrade: Basic monthly/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Renew: Plus monthly" })).toBeInTheDocument();

    const plusCard = screen.getByRole("heading", { name: switchPlus.title.en }).closest("article")!;
    fireEvent.click(within(plusCard).getByRole("button"));
    const secondDialog = await screen.findByRole("dialog");
    expect(within(secondDialog).getByText("Amount due").parentElement).toHaveTextContent("10 Coins");
    fireEvent.click(within(secondDialog).getByRole("button", { name: "Confirm payment of 10 Coins" }));
    await within(secondDialog).findByRole("button", { name: "Refresh Order" });
    await act(async () => fireEvent.click(within(secondDialog).getByRole("button", { name: "Refresh Order" })));
    await waitFor(() => expect(readPlanSwitchState).toHaveBeenCalledTimes(3));
    fireEvent.click(within(secondDialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByText(/Pending downgrade:/)).not.toBeInTheDocument();
    // Mall responsive (2026-12-11): the current plan is named once, in
    // the page header; the per-card copy is hidden in the marketplace view.
    // The renewed expiry therefore lives on the header line, not the card.
    expect(screen.getAllByText(/Current plan: Plus monthly/)).toHaveLength(1);
    const headerCurrent = screen.getByText(/Current plan: Plus monthly, expires/);
    expect(headerCurrent).toHaveTextContent(formatPortalDateTime(renewedUntil, "en"));
    expect(headerCurrent).not.toHaveTextContent(formatPortalDateTime(switchExpiry, "en"));
    expect(plusCard).not.toHaveTextContent(formatPortalDateTime(renewedUntil, "en"));
    expect(commerce.createOrder).toHaveBeenCalledTimes(2);
  });

  test.each(["cancelled", "capture_failed", "delivery_failed"] as const)(
    "%s does not refresh plan state as if fulfillment succeeded",
    async (outcome) => {
      const held = switchOrder();
      const finalOrder: PortalCoinOrder = outcome === "delivery_failed"
        ? { ...held, paymentStatus: "captured", fulfillment: { status: "failed", safeCode: "fulfillment_handler_failed" } }
        : { ...held, paymentStatus: outcome };
      const readPlanSwitchState = vi.fn(async () => switchState());
      const commerce = switchClient({
        readPlanSwitchState,
        cancelOrder: vi.fn(async () => finalOrder),
        getOrder: vi.fn(async () => finalOrder)
      });
      render(createElement(MarketplacePanel, {
        commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
      }));
      const dialog = await confirmSwitch();
      await act(async () => fireEvent.click(within(dialog).getByRole("button", {
        name: outcome === "cancelled" ? "Cancel Order" : "Refresh Order"
      })));
      expect(commerce.getOrder).toHaveBeenCalledTimes(1);
      expect(readPlanSwitchState).toHaveBeenCalledTimes(1);
      fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
      expect(screen.getByRole("button", { name: "Upgrade, pay 5 Coins: Plus monthly" })).toBeInTheDocument();
    }
  );

  test("a newer fulfilled snapshot wins over an older in-flight initial plan read", async () => {
    const oldState = deferred<PortalPlanSwitchState>();
    const readPlanSwitchState = vi.fn()
      .mockImplementationOnce(() => oldState.promise)
      .mockResolvedValue(switchState(switchPlus));
    const commerce = switchClient({
      readPlanSwitchState,
      getOrder: vi.fn(async (): Promise<PortalCoinOrder> => ({ ...switchOrder(), paymentStatus: "captured", fulfillment: { status: "delivered", safeCode: null } }))
    });
    render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    const dialog = await confirmSwitch();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Refresh Order" })));
    await waitFor(() => expect(readPlanSwitchState).toHaveBeenCalledTimes(2));
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(await screen.findByRole("button", { name: "Renew: Plus monthly" })).toBeInTheDocument();
    await act(async () => oldState.resolve(switchState()));
    expect(screen.getByRole("button", { name: "Renew: Plus monthly" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upgrade, pay 5 Coins: Plus monthly" })).not.toBeInTheDocument();
  });

  test("session generation fences old plan refreshes and permits the new session's completed order", async () => {
    const oldRefresh = deferred<PortalPlanSwitchState>();
    const newSessionState = deferred<PortalPlanSwitchState>();
    const readPlanSwitchState = vi.fn()
      .mockResolvedValueOnce(switchState())
      .mockImplementationOnce(() => oldRefresh.promise)
      .mockImplementationOnce(() => newSessionState.promise)
      .mockResolvedValue(switchState(switchPlus));
    const commerce = switchClient({
      readPlanSwitchState,
      getOrder: vi.fn(async (): Promise<PortalCoinOrder> => ({ ...switchOrder(), paymentStatus: "captured", fulfillment: { status: "delivered", safeCode: null } }))
    });
    const props = { commerceClient: commerce, locale: "en" as const, sessionRef: session.sessionRef!, theme: "light" as const };
    const view = render(createElement(MarketplacePanel, { ...props, sessionGeneration: 1 }));
    const dialog = await confirmSwitch();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Refresh Order" })));
    await waitFor(() => expect(readPlanSwitchState).toHaveBeenCalledTimes(2));
    view.rerender(createElement(MarketplacePanel, { ...props, sessionGeneration: 2 }));
    await waitFor(() => expect(readPlanSwitchState).toHaveBeenCalledTimes(3));
    expect(screen.queryByText(/Current plan:/)).not.toBeInTheDocument();
    await act(async () => newSessionState.resolve(switchState()));
    await act(async () => oldRefresh.resolve(switchState(switchPlus, true)));
    expect(screen.queryByText(/Pending downgrade:/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upgrade, pay 5 Coins: Plus monthly" })).toBeInTheDocument();
    // Deliberately reuse the synthetic order ref: de-duplication is session-scoped.
    const newDialog = await confirmSwitch();
    await act(async () => fireEvent.click(within(newDialog).getByRole("button", { name: "Refresh Order" })));
    await waitFor(() => expect(readPlanSwitchState).toHaveBeenCalledTimes(4));
    fireEvent.click(within(newDialog).getByRole("button", { name: "Close" }));
    expect(await screen.findByRole("button", { name: "Renew: Plus monthly" })).toBeInTheDocument();
  });

  test("unmounting fences a pending plan read from a later Marketplace mount", async () => {
    const oldState = deferred<PortalPlanSwitchState>();
    const oldClient = switchClient({ readPlanSwitchState: vi.fn(() => oldState.promise) });
    const first = render(createElement(MarketplacePanel, {
      commerceClient: oldClient, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await waitFor(() => expect(oldClient.readPlanSwitchState).toHaveBeenCalledTimes(1));
    first.unmount();
    const newClient = switchClient();
    render(createElement(MarketplacePanel, {
      commerceClient: newClient, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await screen.findByRole("button", { name: "Upgrade, pay 5 Coins: Plus monthly" });
    await act(async () => oldState.resolve(switchState(switchPlus, true)));
    expect(screen.queryByText(/Pending downgrade:/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upgrade, pay 5 Coins: Plus monthly" })).toBeInTheDocument();
    expect(newClient.readPlanSwitchState).toHaveBeenCalledTimes(1);
  });

  test("a changed session ref ignores an old pending delivery without refreshing the new session", async () => {
    const oldDelivery = deferred<PortalCoinOrder>();
    const readPlanSwitchState = vi.fn(async () => switchState());
    const commerce = switchClient({
      readPlanSwitchState,
      getOrder: vi.fn(() => oldDelivery.promise)
    });
    const props = { commerceClient: commerce, locale: "en" as const, theme: "light" as const };
    const view = render(createElement(MarketplacePanel, {
      ...props, sessionRef: "portal_switch_first"
    }));
    const dialog = await confirmSwitch();
    fireEvent.click(within(dialog).getByRole("button", { name: "Refresh Order" }));
    await waitFor(() => expect(commerce.getOrder).toHaveBeenCalledTimes(1));
    view.rerender(createElement(MarketplacePanel, {
      ...props, sessionRef: "portal_switch_second"
    }));
    await waitFor(() => expect(readPlanSwitchState).toHaveBeenCalledTimes(2));
    expect(readPlanSwitchState).toHaveBeenLastCalledWith({ sessionRef: "portal_switch_second" });
    await act(async () => oldDelivery.resolve({
      ...switchOrder(), paymentStatus: "captured", fulfillment: { status: "delivered", safeCode: null }
    }));
    expect(readPlanSwitchState).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upgrade, pay 5 Coins: Plus monthly" })).toBeInTheDocument();
    expect(screen.queryByText(/Pending downgrade:/)).not.toBeInTheDocument();
  });

  test("background fulfillment refreshes plan state after the user closes the pending modal", async () => {
    const readPlanSwitchState = vi.fn()
      .mockResolvedValueOnce(switchState())
      .mockResolvedValue(switchState(switchPlus));
    const commerce = switchClient({
      readPlanSwitchState,
      getOrder: vi.fn(async (): Promise<PortalCoinOrder> => ({
        ...switchOrder(), paymentStatus: "captured", fulfillment: { status: "delivered", safeCode: null }
      }))
    });
    render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    const dialog = await confirmSwitch();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(readPlanSwitchState).toHaveBeenCalledTimes(2), { timeout: 3500 });
    expect(await screen.findByRole("button", { name: "Renew: Plus monthly" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(commerce.createOrder).toHaveBeenCalledTimes(1);
    expect(commerce.getOrder).toHaveBeenCalledTimes(1);
  });

  test("failed post-fulfillment plan read clears stale plan labels instead of inventing success", async () => {
    // Pin Date just before the pending switch effectiveAt so the banner is
    // not treated as overdue; timers stay real for findBy/waitFor polling.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(switchExpiry) - 1000);
    const quote = switchQuote(switchPlus, 10);
    const readPlanSwitchState = vi.fn()
      .mockResolvedValueOnce(switchState(switchPlus, true))
      .mockRejectedValue(new PortalCoinCommerceClientError("commerce_unavailable", true));
    const commerce = switchClient({
      readPlanSwitchState,
      previewCheckout: vi.fn(async () => quote),
      createOrder: vi.fn(async () => switchOrder(quote)),
      getOrder: vi.fn(async (): Promise<PortalCoinOrder> => ({ ...switchOrder(quote), paymentStatus: "captured", fulfillment: { status: "delivered", safeCode: null } }))
    });
    render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await screen.findByText(/Pending downgrade:/);
    const dialog = await confirmSwitch(switchPlus, 10);
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Refresh Order" })));
    await waitFor(() => expect(readPlanSwitchState).toHaveBeenCalledTimes(2));
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByText(/Pending downgrade:|Current plan:/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Buy with Coins: Plus monthly" })).toBeInTheDocument();
    expect(commerce.createOrder).toHaveBeenCalledTimes(1);
  });

  test("re-reads plan state when a mounted pending downgrade reaches effectiveAt", async () => {
    const dueAt = new Date(switchExpiry).getTime();
    const laterValidUntil = "2026-11-26T08:00:00.000Z";
    vi.useFakeTimers({
      toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"]
    });
    vi.setSystemTime(dueAt - 1000);
    const readPlanSwitchState = vi.fn()
      .mockResolvedValueOnce(switchState(switchPlus, true))
      .mockResolvedValue(switchState(switchBasic, false, laterValidUntil));
    const commerce = switchClient({ readPlanSwitchState });
    render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await act(async () => {
      for (let step = 0; step < 8; step += 1) await Promise.resolve();
    });
    expect(screen.getByText(/Pending downgrade: Basic monthly/)).toBeInTheDocument();
    expect(readPlanSwitchState).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      for (let step = 0; step < 8; step += 1) await Promise.resolve();
    });
    expect(readPlanSwitchState).toHaveBeenCalledTimes(2);
    // Mall responsive (2026-12-11): the current plan is named once, in
    // the page header; the per-card copy is hidden in the marketplace view.
    expect(screen.getAllByText(/Current plan: Basic monthly/)).toHaveLength(1);
    expect(screen.queryByText(/Pending downgrade:/)).not.toBeInTheDocument();
    expect(commerce.createOrder).not.toHaveBeenCalled();
    expect(commerce.listOffers).toHaveBeenCalledTimes(1);
  });

  test("bounds overdue automatic reads and does not restart the budget on focus", async () => {
    usePendingSwitchClock();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const readPlanSwitchState = vi.fn(async () => switchState(switchPlus, true));
    const commerce = switchClient({ readPlanSwitchState });
    render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await settleSwitchRead();
    await advanceSwitchClock(1000);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Pending downgrade:|Current plan:/)).not.toBeInTheDocument();
    await advanceSwitchClock(50_000);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(7);
    await advanceSwitchClock(3_600_000);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(7);
    act(() => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("focus"));
    });
    await settleSwitchRead();
    expect(readPlanSwitchState).toHaveBeenCalledTimes(8);
    await advanceSwitchClock(60_000);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(8);
    expect(commerce.createOrder).not.toHaveBeenCalled();
  });

  test("retries a due read failure after cooldown and coalesces in-flight focus events", async () => {
    usePendingSwitchClock();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const laterRead = deferred<PortalPlanSwitchState>();
    const readPlanSwitchState = vi.fn()
      .mockResolvedValueOnce(switchState(switchPlus, true))
      .mockRejectedValueOnce(new Error("synthetic_unavailable"))
      .mockImplementationOnce(() => laterRead.promise)
      .mockResolvedValue(switchState(switchBasic));
    const commerce = switchClient({ readPlanSwitchState });
    render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await settleSwitchRead();
    await advanceSwitchClock(1000);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Pending downgrade:|Current plan:/)).not.toBeInTheDocument();
    await advanceSwitchClock(9999);
    act(() => window.dispatchEvent(new Event("focus")));
    expect(readPlanSwitchState).toHaveBeenCalledTimes(2);
    await advanceSwitchClock(1);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(3);
    act(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(readPlanSwitchState).toHaveBeenCalledTimes(3);
    await act(async () => laterRead.resolve(switchState(switchBasic)));
    // Mall responsive (2026-12-11): the current plan is named once, in
    // the page header; the per-card copy is hidden in the marketplace view.
    expect(screen.getAllByText(/Current plan: Basic monthly/)).toHaveLength(1);
    await advanceSwitchClock(60_000);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(3);
    expect(commerce.createOrder).not.toHaveBeenCalled();
  });

  test("catches up on visible return after the clock crosses due time without a timer callback", async () => {
    usePendingSwitchClock();
    let visibility: DocumentVisibilityState = "hidden";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    const readPlanSwitchState = vi.fn()
      .mockResolvedValueOnce(switchState(switchPlus, true))
      .mockResolvedValue(switchState(switchBasic));
    const commerce = switchClient({ readPlanSwitchState });
    const view = render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await settleSwitchRead();
    vi.setSystemTime(Date.parse(switchExpiry) + 1000);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(readPlanSwitchState).toHaveBeenCalledTimes(1);
    visibility = "visible";
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await settleSwitchRead();
    expect(readPlanSwitchState).toHaveBeenCalledTimes(2);
    // Mall responsive (2026-12-11): the current plan is named once, in
    // the page header; the per-card copy is hidden in the marketplace view.
    expect(screen.getAllByText(/Current plan: Basic monthly/)).toHaveLength(1);
    view.unmount();
    act(() => window.dispatchEvent(new Event("focus")));
    await advanceSwitchClock(60_000);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  test.each(["generation", "session", "client"] as const)(
    "%s replacement fences a due response and its retry timer",
    async (replacement) => {
      usePendingSwitchClock();
      const oldRead = deferred<PortalPlanSwitchState>();
      const readPlanSwitchState = vi.fn()
        .mockResolvedValueOnce(switchState(switchPlus, true))
        .mockImplementationOnce(() => oldRead.promise)
        .mockResolvedValue(switchState(switchBasic));
      const commerce = switchClient({ readPlanSwitchState });
      const props = {
        commerceClient: commerce, locale: "en" as const, sessionRef: session.sessionRef!,
        sessionGeneration: 1, theme: "light" as const
      };
      const view = render(createElement(MarketplacePanel, props));
      await settleSwitchRead();
      await advanceSwitchClock(1000);
      expect(readPlanSwitchState).toHaveBeenCalledTimes(2);
      const nextClient = replacement === "client" ? switchClient() : commerce;
      view.rerender(createElement(MarketplacePanel, {
        ...props, commerceClient: nextClient,
        sessionRef: replacement === "session" ? "synthetic_new_session" : props.sessionRef,
        sessionGeneration: replacement === "generation" ? 2 : 1
      }));
      await settleSwitchRead();
      await act(async () => oldRead.resolve(switchState(switchPlus, true)));
      expect(screen.queryByText(/Pending downgrade:/)).not.toBeInTheDocument();
      // Mall responsive (2026-12-11): the current plan is named once, in
    // the page header; the per-card copy is hidden in the marketplace view.
    expect(screen.getAllByText(/Current plan: Basic monthly/)).toHaveLength(1);
      await advanceSwitchClock(60_000);
      expect(readPlanSwitchState).toHaveBeenCalledTimes(replacement === "client" ? 2 : 3);
      if (replacement === "client") expect(nextClient.readPlanSwitchState).toHaveBeenCalledTimes(1);
    }
  );

  test("unmount clears a pending deadline and its visibility listeners", async () => {
    usePendingSwitchClock();
    const commerce = switchClient({
      readPlanSwitchState: vi.fn(async () => switchState(switchPlus, true))
    });
    const view = render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await settleSwitchRead();
    view.unmount();
    await advanceSwitchClock(61_000);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(commerce.readPlanSwitchState).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("chunks a pending deadline beyond the signed 32-bit timeout without early reads", async () => {
    const maxTimeout = 2_147_483_647;
    usePendingSwitchClock(maxTimeout + 5000);
    const readPlanSwitchState = vi.fn()
      .mockResolvedValueOnce(switchState(switchPlus, true))
      .mockResolvedValue(switchState(switchBasic));
    const commerce = switchClient({ readPlanSwitchState });
    render(createElement(MarketplacePanel, {
      commerceClient: commerce, locale: "en", sessionRef: session.sessionRef!, theme: "light"
    }));
    await settleSwitchRead();
    await advanceSwitchClock(maxTimeout);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(1);
    await advanceSwitchClock(4999);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(1);
    await advanceSwitchClock(1);
    expect(readPlanSwitchState).toHaveBeenCalledTimes(2);
    // Mall responsive (2026-12-11): the current plan is named once, in
    // the page header; the per-card copy is hidden in the marketplace view.
    expect(screen.getAllByText(/Current plan: Basic monthly/)).toHaveLength(1);
  });

  test.each(["quote_expired", "quote_stale"] as const)(
    "%s focuses a new-preview alert without reusing the rejected confirmation",
    async (code) => {
      const commerce = commerceClient({
        previewCheckout: vi.fn(async () => availableQuote),
        createOrder: vi.fn().mockRejectedValue(new PortalCoinCommerceClientError(code, false))
      });
      render(createElement(MarketplacePanel, {
        commerceClient: commerce,
        locale: "en",
        sessionRef: session.sessionRef ?? null,
        theme: "light"
      }));
      const card = (await screen.findByRole("heading", { name: planOffer.title.en }))
        .closest("article") as HTMLElement;
      fireEvent.click(within(card).getByRole("button"));
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: "Confirm payment of 42 Coins" }));
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Preview again.");
      expect(screen.queryByRole("dialog")).toBeNull();
      await waitFor(() => expect(alert).toHaveFocus());
      expect(commerce.createOrder).toHaveBeenCalledTimes(1);
      fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
      expect(commerce.previewCheckout).toHaveBeenCalledTimes(2);
      expect(commerce.createOrder).toHaveBeenCalledTimes(1);
    }
  );

  test.each([
    ["deferred_transition_conflict", "zh", "已有服务切换尚未完成，请先查看其处理进度。"],
    ["deferred_transition_conflict", "en", "A service change is still pending. Check its progress first."],
    ["wallet_first_deferred_required", "zh", "当前账户需要通过服务切换办理，请刷新商城后查看可用操作。"],
    ["wallet_first_deferred_required", "en", "This account needs a service change. Refresh the Marketplace to see the available options."],
    ["offer_unavailable", "zh", "该商品当前不可用。"],
    ["offer_unavailable", "en", "This product is currently unavailable."]
  ] as const)(
    "presents %s consistently in %s at preview and confirmation without a duplicate submission",
    async (code, locale, expectedText) => {
      for (const phase of ["preview", "confirm"] as const) {
        const failure = new PortalCoinCommerceClientError(code, false);
        const commerce = commerceClient({
          previewCheckout: phase === "preview"
            ? vi.fn().mockRejectedValue(failure)
            : vi.fn(async () => availableQuote),
          createOrder: vi.fn().mockRejectedValue(failure)
        });
        const view = render(createElement(MarketplacePanel, {
          commerceClient: commerce,
          locale,
          sessionRef: session.sessionRef ?? null,
          theme: "light"
        }));
        const card = (await screen.findByRole("heading", {
          name: planOffer.title[locale]
        })).closest("article") as HTMLElement;
        const purchase = within(card).getByRole("button");
        fireEvent.click(purchase);
        if (phase === "confirm") {
          const dialog = await screen.findByRole("dialog");
          fireEvent.click(within(dialog).getByRole("button", {
            name: locale === "zh" ? "确认支付 42 Coins" : "Confirm payment of 42 Coins"
          }));
        }
        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent(expectedText);
        expect(alert).not.toHaveTextContent(/安全重试|Retry safely|deferred_|offer_unavailable/);
        await waitFor(() => expect(alert).toHaveFocus());
        if (phase === "preview") {
          expect(within(alert).queryByRole("button")).toBeNull();
          expect(screen.queryByRole("dialog")).toBeNull();
          expect(commerce.createOrder).not.toHaveBeenCalled();
        } else {
          const dialog = screen.getByRole("dialog");
          const confirm = within(dialog).getByRole("button", {
            name: locale === "zh" ? "确认支付 42 Coins" : "Confirm payment of 42 Coins"
          });
          expect(confirm).toBeDisabled();
          fireEvent.click(confirm);
          expect(commerce.createOrder).toHaveBeenCalledTimes(1);
          fireEvent.click(within(dialog).getByRole("button", {
            name: locale === "zh" ? "关闭" : "Close"
          }));
          await waitFor(() => expect(purchase).toHaveFocus());
        }
        expect(commerce.previewCheckout).toHaveBeenCalledTimes(1);
        view.unmount();
      }
    }
  );

  test("direct confirmation carries no quote-bound purchase terms or coin-type split", async () => {
    const quotedOffer = {
      ...planOffer,
      importantNotices: { zh: ["本次套餐须知"], en: ["Terms for this plan"] }
    };
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => ({ ...availableQuote, offer: quotedOffer }))
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    fireEvent.click(await screen.findByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    }));
    const dialog = await screen.findByRole("dialog", { name: "确认 Coins 购买" });
    // The folded service notes and payment details are gone: the quote-bound
    // purchase terms and the accepted-coin-types split no longer render.
    expect(within(dialog).queryByText("本次套餐须知")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("按订单状态交付")).not.toBeInTheDocument();
    expect(within(dialog).getByText("每月 100 GB · 30 天")).toBeInTheDocument();
    expect(within(dialog).queryByText("已购 Coins、奖励 Coins"))
      .not.toBeInTheDocument();
    expect(within(dialog).getByText("请确认商品和购买金额。")).toBeInTheDocument();
    expect(within(dialog).queryByText(/服务端报价|server Quote/)).not.toBeInTheDocument();
    expect(commerce.createOrder).not.toHaveBeenCalled();
  });

  test("shows no data-pack purchase terms or accepted-coins split in the direct confirmation", async () => {
    const quotedOffer = {
      ...dataPackOffer,
      importantNotices: { zh: ["本次流量包须知"], en: ["Terms for this data pack"] }
    };
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => ({ ...availableQuote, offer: quotedOffer }))
    });
    render(createElement(MarketplacePanel, {
      commerceClient: commerce,
      locale: "en",
      sessionRef: "portal_session_marketplace",
      theme: "dark"
    }));
    fireEvent.click(await screen.findByRole("button", { name: "Buy with Coins: Server data pack" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirm Coins purchase" });
    expect(within(dialog).getByText("50 GB · never expires")).toBeInTheDocument();
    // Neither the folded payment details (accepted coin types) nor the
    // folded service notes (purchase terms) render any more, from the quote
    // or from the catalog.
    expect(within(dialog).queryByText("Accepted Coins")).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("list", { name: "Purchase terms" }))
      .not.toBeInTheDocument();
    expect(within(dialog).queryByText("Terms for this data pack"))
      .not.toBeInTheDocument();
    expect(within(dialog).queryByText(dataPackOffer.importantNotices.en[0])).not.toBeInTheDocument();
    expect(within(dialog).getByText("Review the product and purchase amount.")).toBeInTheDocument();
    expect(commerce.createOrder).not.toHaveBeenCalled();
  });

  test("loads the exact authenticated catalog and groups server Offers", async () => {
    const commerce = commerceClient();
    await openMarketplace(portalClientWithCommerce(commerce));

    await waitFor(() => {
      expect(commerce.listOffers).toHaveBeenCalledWith({
        sessionRef: "portal_session_marketplace"
      });
    });
    const plans = screen.getByRole("region", { name: "套餐" });
    expect(plans).toHaveAttribute("aria-label", "套餐");
    expect(plans).not.toHaveAttribute("aria-labelledby");
    expect(within(plans).queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    const dataPacks = screen.getByRole("region", { name: "流量包" });
    expect(dataPacks).toHaveAttribute("aria-label", "流量包");
    expect(dataPacks).not.toHaveAttribute("aria-labelledby");
    expect(within(dataPacks).queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", {
      name: "服务端基础套餐"
    })).toBeInTheDocument();
    expect(screen.getByRole("heading", {
      name: "服务端流量包"
    })).toBeInTheDocument();
  });

  test("keeps one Portal shell and renders the server Coins catalog price", async () => {
    await openMarketplace(portalClientWithCommerce(commerceClient()));

    expect(document.querySelectorAll(".portal-v2-shell")).toHaveLength(1);
    expect(screen.getAllByRole("navigation", {
      name: "用户中心导航"
    })).toHaveLength(1);
    expect(screen.queryByRole("heading", {
      name: "平台服务商城"
    })).not.toBeInTheDocument();
    expect(screen.queryByText("商品")).not.toBeInTheDocument();
    expect(screen.queryByText("增值项")).not.toBeInTheDocument();
    expect(screen.queryByText("购买暂未开放")).not.toBeInTheDocument();
    expect(screen.queryByText(/购物车|Cart|数量|Quantity/)).not.toBeInTheDocument();

    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article");
    expect(planCard).not.toBeNull();
    expect(within(planCard as HTMLElement).getByText("高速稳定"))
      .toBeInTheDocument();
    expect(within(planCard as HTMLElement).queryByText("30 天 · 每月 100 GB"))
      .not.toBeInTheDocument();
    expect(within(planCard as HTMLElement).getByText("价格").parentElement)
      .toHaveTextContent("价格42 Coins");
    expect(within(planCard as HTMLElement).queryByText("参考价"))
      .not.toBeInTheDocument();
    expect(within(planCard as HTMLElement).queryByText("按订单状态交付"))
      .not.toBeInTheDocument();
    expect(within(planCard as HTMLElement).queryByText("已购 Coins、奖励 Coins"))
      .not.toBeInTheDocument();
    expect(planCard).not.toHaveTextContent(
      /paid_coins|bonus_coins|reward_coins|held_coins/
    );
    expect(within(planCard as HTMLElement).getAllByRole("definition")
      .filter((definition) => definition.textContent === "42 Coins"))
      .toHaveLength(1);
    const zhBuy = within(planCard as HTMLElement).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    });
    expect(within(planCard as HTMLElement).getAllByRole("button")).toHaveLength(1);
    expect(zhBuy.textContent).toBe("使用 Coins 购买");
    expect(zhBuy).toHaveAccessibleName(
      `${zhBuy.textContent}：服务端基础套餐`
    );
    expect(screen.queryByRole("button", { name: /查看详情/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", {
      name: "使用 Coins 购买：服务端流量包"
    })).toBeInTheDocument();
    expect(screen.queryByRole("button", {
      name: "查看详情"
    })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {
      name: "使用 Coins 购买"
    })).not.toBeInTheDocument();
  });

  test("shows honest loading, empty, unavailable, auth-error, and retry states", async () => {
    const pendingCatalog = deferred<PortalCoinOffer[]>();
    const loadingCommerce = commerceClient({
      listOffers: vi.fn(() => pendingCatalog.promise)
    });
    const loadingView = render(createElement(UserPortalPage, {
      initialSession: session,
      portalClient: portalClientWithCommerce(loadingCommerce)
    }));
    const loadingNavigation = await screen.findByRole("navigation", {
      name: "用户中心导航"
    });
    fireEvent.click(within(loadingNavigation).getByRole("button", {
      name: "套餐商城"
    }));
    const loadingNotice = screen.getByRole("status");
    expect(loadingNotice).toHaveTextContent("正在加载商城");
    expect(loadingNotice).toHaveAttribute("data-state", "loading");
    // Unified skeleton: three card placeholders, no spinner.
    expect(loadingNotice.querySelectorAll(
      ".portal-marketplace-skeleton__card"
    )).toHaveLength(3);
    await act(async () => {
      pendingCatalog.resolve([]);
      await pendingCatalog.promise;
    });
    const emptyNotice = await screen.findByRole("status");
    expect(emptyNotice).toHaveTextContent(
      "当前没有可用商品"
    );
    expect(emptyNotice).toHaveAttribute("data-state", "empty");
    expect(emptyNotice).toHaveAttribute("aria-live", "polite");
    const emptyMarker = emptyNotice.querySelector(
      ".portal-notice__marker[aria-hidden=\"true\"]"
    );
    expect(emptyMarker).toBeInTheDocument();
    expect(emptyMarker).toHaveAttribute("fill", "none");
    loadingView.unmount();

    await openMarketplace(createLocalUserPortalClient());
    const unavailableNotice = await screen.findByRole("status");
    expect(unavailableNotice).toHaveTextContent(
      "商城暂时不可用，请稍后再试。"
    );
    expect(unavailableNotice).toHaveAttribute("data-state", "unavailable");
    expect(unavailableNotice).toHaveAttribute("aria-live", "polite");
    expect(screen.queryByText("服务端基础套餐")).not.toBeInTheDocument();
    cleanup();

    const authList = vi.fn()
      .mockRejectedValue(new PortalCoinCommerceClientError(
        "commerce_session_invalid",
        false
      ));
    await openMarketplace(portalClientWithCommerce(commerceClient({
      listOffers: authList
    })));
    const authAlert = await screen.findByRole("alert");
    expect(authAlert).toHaveTextContent("会话已失效，请重新登录");
    expect(authAlert).toHaveAttribute("data-state", "error");
    expect(authAlert).toHaveAttribute("aria-live", "assertive");
    const authMarker = authAlert.querySelector(
      ".portal-notice__marker[aria-hidden=\"true\"]"
    );
    expect(authMarker).toBeInTheDocument();
    expect(authMarker).toHaveAttribute("fill", "none");
    expect(within(authAlert).queryByRole("button", { name: "重试" }))
      .not.toBeInTheDocument();
    cleanup();

    const failingList = vi.fn()
      .mockRejectedValueOnce(new PortalCoinCommerceClientError(
        "commerce_unavailable",
        true
      ))
      .mockResolvedValueOnce([planOffer]);
    const failingCommerce = commerceClient({ listOffers: failingList });
    await openMarketplace(portalClientWithCommerce(failingCommerce));
    const retryAlert = await screen.findByRole("alert");
    expect(retryAlert).toHaveTextContent("商城暂时不可用，请稍后重试。");
    fireEvent.click(within(retryAlert).getByRole("button", { name: "重试" }));
    expect(await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).toBeInTheDocument();
    expect(failingList).toHaveBeenCalledTimes(2);
  });

  test("opens direct Quote confirmation with one dialog and restores the purchase origin", async () => {
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote)
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    const purchase = within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    });

    fireEvent.click(purchase);
    const purchaseDialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    const currentTheme = document.querySelector<HTMLElement>(
      ".portal-v2-shell"
    )?.dataset.portalTheme;
    const dialogTheme = purchaseDialog.closest<HTMLElement>(
      ".portal-coins-dialog-theme"
    );
    expect(currentTheme).toMatch(/^(light|dark)$/);
    expect(dialogTheme).toContainElement(purchaseDialog);
    expect(dialogTheme?.dataset.portalTheme).toBe(currentTheme);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(commerce.getOffer).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      offerRef: "offer_plan_basic"
    });
    expect(commerce.previewCheckout).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      offerRef: "offer_plan_basic"
    });
    expect(within(purchaseDialog).getByText("42 Coins"))
      .toBeInTheDocument();
    // The folded before/after balance rows are gone with the payment
    // details disclosure.
    expect(within(purchaseDialog).queryByText(/之前: 52/))
      .not.toBeInTheDocument();
    expect(commerce.createOrder).not.toHaveBeenCalled();
    fireEvent.keyDown(purchaseDialog, { key: "Escape" });
    await waitFor(() => expect(purchase).toHaveFocus());
    fireEvent.click(purchase);
    const reopenedDialog = await screen.findByRole("dialog", { name: "确认 Coins 购买" });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(within(reopenedDialog).getByRole("button", {
      name: "关闭"
    }));
    await waitFor(() => expect(purchase).toHaveFocus());
  });

  test("uses accessible loading and safe failure surfaces without mounting a blank dialog", async () => {
    const detail = deferred<PortalCoinOffer>();
    const preview = deferred<PortalCoinQuote>();
    const commerce = commerceClient({
      getOffer: vi.fn(() => detail.promise),
      previewCheckout: vi.fn(() => preview.promise)
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    const purchaseAction = within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    });
    fireEvent.click(purchaseAction);

    const detailLoadingNotice = screen.getByRole("status");
    expect(detailLoadingNotice).toHaveTextContent(
      "正在确认商品信息"
    );
    expect(detailLoadingNotice).toHaveAttribute("data-state", "loading");
    expect(detailLoadingNotice.querySelector(
      ".portal-notice__indicator--loading[aria-hidden=\"true\"]"
    )).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => {
      detail.resolve(planOffer);
      await detail.promise;
    });
    const quoteLoadingNotice = await screen.findByRole("status");
    expect(quoteLoadingNotice).toHaveTextContent(
      "正在计算购买金额"
    );
    expect(quoteLoadingNotice).toHaveAttribute("data-state", "loading");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => {
      preview.reject(new PortalCoinCommerceClientError(
        "commerce_unavailable",
        true
      ));
      await preview.promise.catch(() => undefined);
    });
    const flowErrorNotice = await screen.findByRole("alert");
    expect(flowErrorNotice).toHaveTextContent(
      "商城暂时不可用，请稍后重试。"
    );
    expect(flowErrorNotice).toHaveAttribute("data-state", "error");
    expect(flowErrorNotice).toHaveAttribute("aria-live", "assertive");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("does not let an older purchase continuation replace a newer product quote", async () => {
    const oldPlanDetail = deferred<PortalCoinOffer>();
    const currentDataPackDetail = deferred<PortalCoinOffer>();
    const previewCheckout = vi.fn(async () => ({
      ...availableQuote,
      offer: dataPackOffer
    }));
    const commerce = commerceClient({
      getOffer: vi.fn(({ offerRef }) => (
        offerRef === planOffer.offerRef
          ? oldPlanDetail.promise
          : currentDataPackDetail.promise
      )),
      previewCheckout
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    const dataPackCard = screen.getByRole("heading", {
      name: "服务端流量包"
    }).closest("article") as HTMLElement;
    const oldPurchase = within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    });
    const currentPurchase = within(dataPackCard).getByRole("button", {
      name: "使用 Coins 购买：服务端流量包"
    });

    await act(async () => {
      oldPurchase.click();
      currentPurchase.click();
    });
    await act(async () => {
      currentDataPackDetail.resolve(dataPackOffer);
      await currentDataPackDetail.promise;
    });
    const currentDialog = await screen.findByRole("dialog", { name: "确认 Coins 购买" });
    expect(within(currentDialog).getByRole("heading", { name: "服务端流量包" })).toBeInTheDocument();
    await act(async () => {
      oldPlanDetail.resolve(planOffer);
      await oldPlanDetail.promise;
    });

    expect(previewCheckout).toHaveBeenCalledTimes(1);
    expect(previewCheckout).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      offerRef: dataPackOffer.offerRef
    });
    expect(within(currentDialog).getByRole("heading", { name: "服务端流量包" })).toBeInTheDocument();
    expect(within(currentDialog).queryByRole("heading", { name: "服务端基础套餐" })).not.toBeInTheDocument();
    expect(commerce.createOrder).not.toHaveBeenCalled();
  });

  test("blocks repeated confirmation after a non-retryable create failure", async () => {
    const createOrder = vi.fn().mockRejectedValue(
      new PortalCoinCommerceClientError("commerce_session_invalid", false)
    );
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote),
      createOrder
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    const purchaseAction = within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    });
    fireEvent.click(purchaseAction);
    const dialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    const confirm = within(dialog).getByRole("button", {
      name: "确认支付 42 Coins"
    });
    fireEvent.click(confirm);

    expect(await within(dialog).findByText("会话已失效，请重新登录。"))
      .toBeInTheDocument();
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(createOrder).toHaveBeenCalledTimes(1);
    const close = within(dialog).getByRole("button", { name: "关闭" });
    expect(close).not.toBeDisabled();
    fireEvent.click(close);
    await waitFor(() => expect(purchaseAction).toHaveFocus());
    expect(screen.queryByRole("dialog", {
      name: "确认 Coins 购买"
    })).not.toBeInTheDocument();
  });

  test("keeps the create intent owned while the Order POST is submitting", async () => {
    const pendingOrder = deferred<PortalCoinOrder>();
    const createOrder = vi.fn(() => pendingOrder.promise);
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote),
      createOrder
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    }));
    const dialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    fireEvent.click(within(dialog).getByRole("button", {
      name: "确认支付 42 Coins"
    }));
    await waitFor(() => expect(createOrder).toHaveBeenCalledTimes(1));

    const close = within(dialog).getByRole("button", { name: "关闭" });
    expect(dialog).toHaveAttribute("aria-busy", "true");
    expect(close).toBeDisabled();
    fireEvent.click(close);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.getByRole("dialog", {
      name: "确认 Coins 购买"
    })).toBeInTheDocument();
    const dataPackCard = screen.getByRole("heading", {
      name: "服务端流量包"
    }).closest("article") as HTMLElement;
    expect(within(dataPackCard).getByRole("button", {
      name: "使用 Coins 购买：服务端流量包"
    })).toBeDisabled();

    await act(async () => {
      pendingOrder.resolve(heldOrder);
      await pendingOrder.promise;
    });
    expect(await within(dialog).findByText("正在为你开通 服务端基础套餐 订阅…"))
      .toBeInTheDocument();
    expect(close).not.toBeDisabled();
    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(createOrder).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      quoteRef: "quote_plan_basic",
      idempotencyKey: expect.any(String)
    });
  });

  test("moves from the purchase action to Quote, explicit confirm, held status, cancel, and GET readback", async () => {
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote),
      createOrder: vi.fn(async () => heldOrder),
      cancelOrder: vi.fn(async () => heldOrder),
      getOrder: vi.fn(async () => cancelledOrder)
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    }));
    const quoteDialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    fireEvent.click(within(quoteDialog).getByRole("button", {
      name: "确认支付 42 Coins"
    }));

    expect(await within(quoteDialog).findByText("正在为你开通 服务端基础套餐 订阅…"))
      .toHaveAttribute("aria-live", "polite");
    expect(quoteDialog.querySelector(".portal-coins-status-spinner"))
      .toHaveAttribute("aria-hidden", "true");
    expect(commerce.createOrder).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      quoteRef: "quote_plan_basic",
      idempotencyKey: expect.any(String)
    });
    fireEvent.click(within(quoteDialog).getByRole("button", {
      name: "取消订单"
    }));
    expect(await within(quoteDialog).findByText(
      "订单已取消，预留已释放"
    )).toBeInTheDocument();
    expect(commerce.cancelOrder).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      orderRef: "order_plan_basic",
      idempotencyKey: expect.any(String)
    });
    expect(commerce.getOrder).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      orderRef: "order_plan_basic"
    });
  });

  test("reopens a non-terminal Order instead of discarding it for another product", async () => {
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote),
      createOrder: vi.fn(async () => heldOrder),
      getOrder: vi.fn(async () => heldOrder)
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    const purchaseAction = within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    });
    fireEvent.click(purchaseAction);
    const orderDialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    fireEvent.click(within(orderDialog).getByRole("button", {
      name: "确认支付 42 Coins"
    }));
    expect(await within(orderDialog).findByText("正在为你开通 服务端基础套餐 订阅…"))
      .toBeInTheDocument();
    fireEvent.click(within(orderDialog).getByRole("button", {
      name: "关闭"
    }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    const dataPackCard = screen.getByRole("heading", {
      name: "服务端流量包"
    }).closest("article") as HTMLElement;
    fireEvent.click(within(dataPackCard).getByRole("button", {
      name: "使用 Coins 购买：服务端流量包"
    }));

    const reopenedDialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    expect(within(reopenedDialog).getByText("正在为你开通 服务端基础套餐 订阅…"))
      .toBeInTheDocument();
    expect(within(reopenedDialog).getByRole("status")).toHaveTextContent(
      "你有一笔订单尚未完成，已打开该订单供你查看进度。"
    );
    expect(commerce.getOffer).toHaveBeenCalledTimes(1);
    expect(commerce.previewCheckout).toHaveBeenCalledTimes(1);
    expect(commerce.createOrder).toHaveBeenCalledTimes(1);
  });

  test("opens a recovered non-terminal Order once and respects an explicit close", async () => {
    window.sessionStorage.setItem(
      PORTAL_COIN_ORDER_STORAGE_KEY,
      JSON.stringify({ orderRef: heldOrder.orderRef })
    );
    const getOrder = vi.fn(async () => heldOrder);
    await openMarketplace(portalClientWithCommerce(commerceClient({
      getOrder
    })));

    const recoveredDialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    expect(within(recoveredDialog).getByText("正在为你开通 服务端基础套餐 订阅…"))
      .toBeInTheDocument();
    expect(getOrder).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      orderRef: heldOrder.orderRef
    });

    fireEvent.click(within(recoveredDialog).getByRole("button", {
      name: "关闭"
    }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  test("uses GET refresh for captured delivery and never invents success", async () => {
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote),
      createOrder: vi.fn(async () => heldOrder),
      getOrder: vi.fn(async () => deliveredOrder)
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    }));
    const dialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    fireEvent.click(within(dialog).getByRole("button", {
      name: "确认支付 42 Coins"
    }));
    expect(await within(dialog).findByText("正在为你开通 服务端基础套餐 订阅…"))
      .toBeInTheDocument();
    expect(within(dialog).queryByRole("status")).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/恭喜你，服务端基础套餐 订阅已开通，将于 .+ 生效/))
      .not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", {
      name: "刷新订单"
    }));
    expect(await within(dialog).findByText(/恭喜你，服务端基础套餐 订阅已开通，将于 .+ 生效/))
      .toBeInTheDocument();
  });

  test("succeeded dialog offers Start using, which closes it and opens the overview", async () => {
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote),
      createOrder: vi.fn(async () => heldOrder),
      getOrder: vi.fn(async () => deliveredOrder)
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    }));
    const dialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    fireEvent.click(within(dialog).getByRole("button", {
      name: "确认支付 42 Coins"
    }));
    expect(await within(dialog).findByText("正在为你开通 服务端基础套餐 订阅…"))
      .toBeInTheDocument();
    // Not yet succeeded: no Start using action.
    expect(within(dialog).queryByRole("button", { name: "开始使用" }))
      .not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", {
      name: "刷新订单"
    }));
    const start = await within(dialog).findByRole("button", {
      name: "开始使用"
    });
    expect(start).toHaveClass("portal-coins-dialog__primary");
    fireEvent.click(start);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    // The overview (dashboard view) is what renders after the jump.
    await waitFor(() => {
      expect(document.querySelector(".portal-home-overview"))
        .not.toBeNull();
    });
  });

  test("refreshes the real Portal Wallet balance after Marketplace Hold and capture", async () => {
    const wallet: PortalWalletClient = {
      getSummary: vi.fn()
        .mockResolvedValueOnce(walletSummary(1000, 0))
        .mockResolvedValueOnce(walletSummary(800, 200))
        .mockResolvedValue(walletSummary(800, 0)),
      listLedger: vi.fn(async () => ({ entries: [], nextCursor: null }))
    };
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote),
      createOrder: vi.fn(async () => heldOrder),
      getOrder: vi.fn(async () => deliveredOrder)
    });
    const client = portalClientWithCommerce(commerce);
    client.wallet = wallet;

    await openMarketplace(client);
    expect(await screen.findByText("Coins · 1000")).toBeInTheDocument();

    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    }));
    const dialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    fireEvent.click(within(dialog).getByRole("button", {
      name: "确认支付 42 Coins"
    }));

    expect(await within(dialog).findByText("正在为你开通 服务端基础套餐 订阅…"))
      .toBeInTheDocument();
    expect(await screen.findByText("Coins · 800")).toBeInTheDocument();
    expect(wallet.getSummary).toHaveBeenCalledTimes(2);

    fireEvent.click(within(dialog).getByRole("button", {
      name: "刷新订单"
    }));
    expect(await within(dialog).findByText(/恭喜你，服务端基础套餐 订阅已开通，将于 .+ 生效/))
      .toBeInTheDocument();
    await waitFor(() => {
      expect(wallet.getSummary).toHaveBeenCalledTimes(3);
    });
    expect(screen.getByText("Coins · 800")).toBeInTheDocument();
  });

  test("keeps an insufficient Quote in the purchase dialog without exposing recharge UI", async () => {
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => insufficientQuote)
    });
    await openMarketplace(portalClientWithCommerce(commerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    const purchaseAction = within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    });
    fireEvent.click(purchaseAction);
    const coinsDialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    expect(within(coinsDialog).getByRole("button", {
      name: "确认支付 15 Coins"
    })).toBeDisabled();
    expect(within(coinsDialog).queryByRole("button", {
      name: "打开充值"
    })).not.toBeInTheDocument();
    expect(within(coinsDialog).getByText(/缺少 5 Coins/))
      .toBeInTheDocument();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.queryByRole("dialog", { name: "充值 Coins" }))
      .not.toBeInTheDocument();
    expect(commerce.createOrder).not.toHaveBeenCalled();
  });

  test("keeps bilingual capability parity and the unknown Wallet balance boundary", async () => {
    await openMarketplace(portalClientWithCommerce(commerceClient()));
    expect(await screen.findByText("Coins · --")).toBeInTheDocument();
    const topbar = document.querySelector(".portal-v2-topbar") as HTMLElement;
    fireEvent.click(within(topbar).getByRole("button", { name: "账户菜单" }));
    const accountMenu = screen.getByRole("menu", { name: "账户菜单" });
    fireEvent.click(within(accountMenu).getByRole("menuitem", { name: "设置" }));
    // The topbar also carries a locale switch (concept topbar), so scope
    // the click to the Settings panel's own switch.
    const settingsPanel = document.querySelector(".portal-v2-settings-panel") as HTMLElement;
    fireEvent.click(within(settingsPanel).getByRole("button", { name: "EN" }));
    fireEvent.click(within(screen.getByRole("navigation", {
      name: "User center navigation"
    })).getByRole("button", { name: "Marketplace" }));

    const plans = await screen.findByRole("region", { name: "Plans" });
    expect(plans).toHaveAttribute("aria-label", "Plans");
    expect(plans).not.toHaveAttribute("aria-labelledby");
    expect(within(plans).queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    const dataPacks = screen.getByRole("region", { name: "Data packs" });
    expect(dataPacks).toHaveAttribute("aria-label", "Data packs");
    expect(dataPacks).not.toHaveAttribute("aria-labelledby");
    expect(within(dataPacks).queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    expect(within(dataPacks).getByRole("heading", { level: 3, name: "Server data pack" })).toBeInTheDocument();
    expect(within(dataPacks).getByRole("button", { name: "Buy with Coins: Server data pack" })).toBeInTheDocument();
    const englishCard = screen.getByRole("heading", {
      name: "Server basic plan"
    }).closest("article") as HTMLElement;
    expect(within(englishCard).getByText("Fast and stable"))
      .toBeInTheDocument();
    expect(within(englishCard).getByText("Price").parentElement)
      .toHaveTextContent("Price42 Coins");
    const englishBuy = within(englishCard).getByRole("button", {
      name: "Buy with Coins: Server basic plan"
    });
    expect(within(englishCard).getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Details/ })).not.toBeInTheDocument();
    expect(englishBuy.textContent).toBe("Buy with Coins");
    expect(englishBuy).toHaveAccessibleName(
      `${englishBuy.textContent}: Server basic plan`
    );
    expect(screen.getByText("Coins · --")).toBeInTheDocument();
  });

  test("latest session catalog wins and logout ignores the old catalog", async () => {
    const first = deferred<PortalCoinOffer[]>();
    const second = deferred<PortalCoinOffer[]>();
    const listOffers = vi.fn(({ sessionRef }: { sessionRef: string }) => (
      sessionRef === "portal_session_first" ? first.promise : second.promise
    ));
    const commerce = commerceClient({ listOffers });
    const view = render(createElement(MarketplacePanel, {
      commerceClient: commerce,
      locale: "en",
      sessionRef: "portal_session_first",
      theme: "light"
    }));
    view.rerender(createElement(MarketplacePanel, {
      commerceClient: commerce,
      locale: "en",
      sessionRef: "portal_session_second",
      theme: "light"
    }));
    await act(async () => {
      first.resolve([planOffer]);
      second.resolve([dataPackOffer]);
      await Promise.all([first.promise, second.promise]);
    });
    expect(screen.queryByRole("heading", {
      name: "Server basic plan"
    })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", {
      name: "Server data pack"
    })).toBeInTheDocument();
    view.unmount();

    const oldCatalog = deferred<PortalCoinOffer[]>();
    const oldCommerce = commerceClient({
      listOffers: vi.fn(() => oldCatalog.promise)
    });
    const oldClient = portalClientWithCommerce(oldCommerce);
    oldClient.authenticate = vi.fn(async () => session);
    await loginAndOpenMarketplace(oldClient);
    await clickAccountLogout();
    await act(async () => {
      oldCatalog.resolve([planOffer]);
      await oldCatalog.promise;
    });
    expect(screen.getByRole("button", { name: "登录" })).toBeInTheDocument();
    expect(screen.queryByText("服务端基础套餐")).not.toBeInTheDocument();
  });

  test("session replacement clears a pending product surface and ignores its old detail", async () => {
    const oldDetail = deferred<PortalCoinOffer>();
    const getOffer = vi.fn(({
      sessionRef,
      offerRef
    }: {
      sessionRef: string;
      offerRef: string;
    }) => (
      sessionRef === "portal_session_first"
        ? oldDetail.promise
        : Promise.resolve(
            offerRef === dataPackOffer.offerRef ? dataPackOffer : planOffer
          )
    ));
    const commerce = commerceClient({
      getOffer,
      previewCheckout: vi.fn(async () => ({ ...availableQuote, offer: dataPackOffer })),
      listOffers: vi.fn(async ({ sessionRef }) => (
        sessionRef === "portal_session_first"
          ? [planOffer]
          : [dataPackOffer]
      ))
    });
    const view = render(createElement(MarketplacePanel, {
      commerceClient: commerce,
      locale: "en",
      sessionRef: "portal_session_first",
      theme: "light"
    }));
    const oldCard = (await screen.findByRole("heading", {
      name: "Server basic plan"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(oldCard).getByRole("button", {
      name: "Buy with Coins: Server basic plan"
    }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Checking product information"
    );

    view.rerender(createElement(MarketplacePanel, {
      commerceClient: commerce,
      locale: "en",
      sessionRef: "portal_session_second",
      theme: "light"
    }));
    expect(await screen.findByRole("heading", {
      name: "Server data pack"
    })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.querySelector(".portal-coins-dialog-theme"))
        .not.toBeInTheDocument();
    });
    await act(async () => {
      oldDetail.resolve(planOffer);
      await oldDetail.promise;
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(commerce.previewCheckout).not.toHaveBeenCalled();

    const currentCard = screen.getByRole("heading", {
      name: "Server data pack"
    }).closest("article") as HTMLElement;
    fireEvent.click(within(currentCard).getByRole("button", {
      name: "Buy with Coins: Server data pack"
    }));
    const currentDialog = await screen.findByRole("dialog", { name: "Confirm Coins purchase" });
    expect(within(currentDialog).getByRole("heading", { name: "Server data pack" })).toBeInTheDocument();
    expect(getOffer).toHaveBeenLastCalledWith({
      sessionRef: "portal_session_second",
      offerRef: "offer_data_pack"
    });
  });

  test("logout removes Order recovery before a different user can mount Commerce", async () => {
    const firstCommerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote),
      createOrder: vi.fn(async () => heldOrder)
    });
    await openMarketplace(portalClientWithCommerce(firstCommerce));
    const planCard = (await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(planCard).getByRole("button", {
      name: "使用 Coins 购买：服务端基础套餐"
    }));
    const orderDialog = await screen.findByRole("dialog", {
      name: "确认 Coins 购买"
    });
    fireEvent.click(within(orderDialog).getByRole("button", {
      name: "确认支付 42 Coins"
    }));
    expect(await within(orderDialog).findByText("正在为你开通 服务端基础套餐 订阅…"))
      .toBeInTheDocument();
    expect(window.sessionStorage.getItem(PORTAL_COIN_ORDER_STORAGE_KEY))
      .not.toBeNull();
    fireEvent.click(within(orderDialog).getByRole("button", {
      name: "关闭"
    }));
    await clickAccountLogout();
    expect(window.sessionStorage.getItem(PORTAL_COIN_ORDER_STORAGE_KEY))
      .toBeNull();
    cleanup();

    const getOrder = vi.fn(async () => heldOrder);
    const secondCommerce = commerceClient({ getOrder });
    const secondSession: PortalSession = {
      ...session,
      sessionRef: "portal_session_second_user",
      userRef: "user_second",
      displayName: "Second user"
    };
    render(createElement(UserPortalPage, {
      initialSession: secondSession,
      portalClient: portalClientWithCommerce(secondCommerce)
    }));
    const navigation = await screen.findByRole("navigation", {
      name: "用户中心导航"
    });
    fireEvent.click(within(navigation).getByRole("button", {
      name: "套餐商城"
    }));
    expect(await screen.findByRole("heading", {
      name: "服务端基础套餐"
    })).toBeInTheDocument();
    expect(getOrder).not.toHaveBeenCalled();
  });

  test("logout stays usable when exact Order recovery removal is unavailable", async () => {
    const removeItem = vi.spyOn(Storage.prototype, "removeItem")
      .mockImplementation((key) => {
        if (key === PORTAL_COIN_ORDER_STORAGE_KEY) {
          throw new DOMException("storage unavailable");
        }
      });
    render(createElement(UserPortalPage, {
      initialSession: session,
      portalClient: portalClientWithCommerce(commerceClient())
    }));
    await clickAccountLogout();

    expect(removeItem).toHaveBeenCalledWith(PORTAL_COIN_ORDER_STORAGE_KEY);
    expect(screen.getByRole("heading", { name: "欢迎回来" }))
      .toBeInTheDocument();
  });

  test("same-session client replacement fences a pending Quote but preserves the next client", async () => {
    const oldQuote = deferred<PortalCoinQuote>();
    const oldCommerce = commerceClient({
      previewCheckout: vi.fn(() => oldQuote.promise)
    });
    const currentCommerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote)
    });
    const view = render(createElement(MarketplacePanel, {
      commerceClient: oldCommerce,
      locale: "en",
      sessionRef: "portal_session_marketplace",
      theme: "dark"
    }));
    const oldCard = (await screen.findByRole("heading", {
      name: "Server basic plan"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(oldCard).getByRole("button", {
      name: "Buy with Coins: Server basic plan"
    }));
    await waitFor(() => {
      expect(oldCommerce.previewCheckout).toHaveBeenCalledTimes(1);
    });

    view.rerender(createElement(MarketplacePanel, {
      commerceClient: currentCommerce,
      locale: "en",
      sessionRef: "portal_session_marketplace",
      theme: "dark"
    }));
    await act(async () => {
      oldQuote.resolve(availableQuote);
      await oldQuote.promise;
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", {
        name: "Confirm Coins purchase"
      })).not.toBeInTheDocument();
    });
    expect(screen.getAllByRole("definition")
      .filter((definition) => definition.textContent === "42 Coins"))
      .toHaveLength(1);

    const currentCard = (await screen.findByRole("heading", {
      name: "Server basic plan"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(currentCard).getByRole("button", {
      name: "Buy with Coins: Server basic plan"
    }));
    expect(await screen.findByRole("dialog", {
      name: "Confirm Coins purchase"
    })).toBeInTheDocument();
    expect(currentCommerce.getOffer).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      offerRef: "offer_plan_basic"
    });
    expect(currentCommerce.previewCheckout).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      offerRef: "offer_plan_basic"
    });
  });

  test("same-session client replacement fences a Quote after its owned create fails", async () => {
    const oldCreate = deferred<PortalCoinOrder>();
    const oldCommerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote),
      createOrder: vi.fn(() => oldCreate.promise)
    });
    const currentCommerce = commerceClient({
      previewCheckout: vi.fn(async () => availableQuote)
    });
    const view = render(createElement(MarketplacePanel, {
      commerceClient: oldCommerce,
      locale: "en",
      sessionRef: "portal_session_marketplace",
      theme: "dark"
    }));
    const oldCard = (await screen.findByRole("heading", {
      name: "Server basic plan"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(oldCard).getByRole("button", {
      name: "Buy with Coins: Server basic plan"
    }));
    const dialog = await screen.findByRole("dialog", {
      name: "Confirm Coins purchase"
    });
    fireEvent.click(within(dialog).getByRole("button", {
      name: "Confirm payment of 42 Coins"
    }));
    await waitFor(() => {
      expect(oldCommerce.createOrder).toHaveBeenCalledTimes(1);
    });

    view.rerender(createElement(MarketplacePanel, {
      commerceClient: currentCommerce,
      locale: "en",
      sessionRef: "portal_session_marketplace",
      theme: "dark"
    }));
    await act(async () => {
      oldCreate.reject(new PortalCoinCommerceClientError(
        "commerce_request_failed",
        true
      ));
      await oldCreate.promise.catch(() => undefined);
    });

    await waitFor(() => {
      expect(screen.queryByRole("dialog", {
        name: "Confirm Coins purchase"
      })).not.toBeInTheDocument();
    });
    expect(screen.getAllByRole("definition")
      .filter((definition) => definition.textContent === "42 Coins"))
      .toHaveLength(1);

    const currentCard = (await screen.findByRole("heading", {
      name: "Server basic plan"
    })).closest("article") as HTMLElement;
    fireEvent.click(within(currentCard).getByRole("button", {
      name: "Buy with Coins: Server basic plan"
    }));
    expect(await screen.findByRole("dialog", {
      name: "Confirm Coins purchase"
    })).toBeInTheDocument();
    expect(currentCommerce.getOffer).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      offerRef: "offer_plan_basic"
    });
    expect(currentCommerce.previewCheckout).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace",
      offerRef: "offer_plan_basic"
    });
  });

  test("keeps no-notice card actions as the final auto-pushed child", async () => {
    const noNoticeOffer: PortalCoinOffer = {
      ...planOffer,
      offerRef: "offer_plan_without_notices",
      offerVersionRef: "offer_version_plan_without_notices",
      importantNotices: { zh: [], en: [] }
    };
    render(createElement(MarketplacePanel, {
      commerceClient: commerceClient({
        listOffers: vi.fn(async () => [noNoticeOffer])
      }),
      locale: "en",
      sessionRef: "portal_session_marketplace",
      theme: "dark"
    }));

    const card = (await screen.findByRole("heading", {
      name: "Server basic plan"
    })).closest("article") as HTMLElement;
    const actions = card.querySelector<HTMLElement>(
      ".portal-marketplace-card__actions"
    );
    expect(card.querySelector(".portal-marketplace-card__notices")).toBeNull();
    expect(actions).not.toBeNull();
    expect(actions?.parentElement).toBe(card);
    expect(card.lastElementChild).toBe(actions);

    const css = readCommerceCss();
    const articleRule = cssRuleBlock(
      css,
      ".portal-v2-shell .portal-marketplace-card article"
    );
    const actionsRule = cssRuleBlock(
      css,
      ".portal-v2-shell .portal-marketplace-card__actions"
    );
    expect(css).not.toMatch(
      /grid-template-rows\s*:\s*auto\s+auto\s+auto\s+1fr\s+auto\s*;/
    );
    expect(articleRule).toMatch(/(?:^|\s)display\s*:\s*flex\s*;/);
    expect(articleRule).toMatch(
      /(?:^|\s)flex-direction\s*:\s*column\s*;/
    );
    expect(actionsRule).toMatch(/(?:^|\s)margin-top\s*:\s*auto\s*;/);
  });

  test("owned packs come from owner orders across explicit pages and survive reopening the marketplace", async () => {
    const pack: PortalCoinOrder = { ...deliveredOrder, orderRef: "order_owned_pack",
      offer: dataPackOffer };
    const cursor = { afterCreatedAt: deliveredOrder.createdAt, afterOrderRef: deliveredOrder.orderRef };
    const listOrders = vi.fn()
      .mockResolvedValueOnce({ orders: [deliveredOrder, { ...pack, paymentStatus: "held" }], nextCursor: cursor })
      .mockResolvedValueOnce({ orders: [pack], nextCursor: null })
      .mockResolvedValueOnce({ orders: [pack], nextCursor: null });
    const commerce = commerceClient({ listOrders,
      getDataPackDelivery: vi.fn(async () => ({ orderRef: pack.orderRef,
        subscriptionUrl: "https://subscriptions.example.test/s/synthetic-owned-pack",
        usage: { usedBytes: null, totalBytes: 1000, remainingBytes: null,
          collectionStatus: "pending" as const, updatedAt: null, exhausted: null } })) });
    const props = { commerceClient: commerce, locale: "en" as const,
      sessionRef: "portal_session_marketplace", theme: "dark" as const };
    const view = render(createElement(MarketplacePanel, props));
    const owned = await screen.findByRole("region", { name: "Owned data packs" });
    await within(owned).findByRole("button", { name: "Load more orders" });
    expect(within(owned).queryByText("No owned data packs yet.")).toBeNull();
    expect(within(owned).queryByRole("button", { name: /View data pack/ })).toBeNull();
    expect(listOrders).toHaveBeenCalledTimes(1);
    fireEvent.click(within(owned).getByRole("button", { name: "Load more orders" }));
    fireEvent.click(await within(owned).findByRole("button", { name: "View data pack: Server data pack" }));
    const dialog = await screen.findByRole("dialog", { name: "Subscription delivery" });
    await within(dialog).findByRole("textbox", { name: "Subscription link" });
    expect(listOrders).toHaveBeenNthCalledWith(2, { sessionRef: props.sessionRef, limit: 25, ...cursor });
    expect(commerce.getDataPackDelivery).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("textbox", { name: "Subscription link" })).toBeNull();
    view.unmount();
    render(createElement(MarketplacePanel, props));
    await screen.findByRole("button", { name: "View data pack: Server data pack" });
    expect(commerce.createOrder).not.toHaveBeenCalled();
    expect(commerce.rotateDataPackDelivery).not.toHaveBeenCalled();
    expect(commerce.getDataPackDelivery).toHaveBeenCalledTimes(1);
  });

  test("owned pack history rejects late account replies and does not fetch credentials while listing", async () => {
    const oldPack: PortalCoinOrder = { ...deliveredOrder, orderRef: "order_old_owner", offer: dataPackOffer };
    const newPack: PortalCoinOrder = { ...oldPack, orderRef: "order_new_owner",
      offer: { ...dataPackOffer, title: { zh: "新账户流量包", en: "New owner's pack" } } };
    let resolveOld!: (page: { orders: PortalCoinOrder[]; nextCursor: null }) => void;
    const listOrders = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce({ orders: [newPack], nextCursor: null });
    const commerce = commerceClient({ listOrders });
    const props = { commerceClient: commerce, locale: "en" as const, theme: "light" as const };
    const view = render(createElement(MarketplacePanel, { ...props, sessionRef: "session_alpha", sessionGeneration: 1 }));
    view.rerender(createElement(MarketplacePanel, { ...props, sessionRef: "session_beta", sessionGeneration: 2 }));
    await screen.findByRole("button", { name: "View data pack: New owner's pack" });
    await act(async () => resolveOld({ orders: [oldPack], nextCursor: null }));
    expect(screen.queryByRole("button", { name: "View data pack: Server data pack" })).toBeNull();
    expect(listOrders.mock.calls.map(([input]) => input.sessionRef)).toEqual(["session_alpha", "session_beta"]);
    expect(commerce.getDataPackDelivery).not.toHaveBeenCalled();
    expect(commerce.rotateDataPackDelivery).not.toHaveBeenCalled();
  });

  test("owned history retries a failed later page without hiding owned packs or silently ending pagination", async () => {
    const pack: PortalCoinOrder = { ...deliveredOrder, orderRef: "order_owned_pack", offer: dataPackOffer };
    const cursor = { afterCreatedAt: pack.createdAt, afterOrderRef: pack.orderRef };
    const listOrders = vi.fn()
      .mockResolvedValueOnce({ orders: [pack], nextCursor: cursor })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ orders: [], nextCursor: cursor });
    const commerce = commerceClient({ listOrders });
    render(createElement(MarketplacePanel, { commerceClient: commerce, sessionRef: "session_alpha",
      sessionGeneration: 1, locale: "en", theme: "dark" }));
    const owned = await screen.findByRole("region", { name: "Owned data packs" });
    fireEvent.click(await within(owned).findByRole("button", { name: "Load more orders" }));
    fireEvent.click(await within(owned).findByRole("button", { name: "Retry reading orders" }));
    await waitFor(() => expect(listOrders).toHaveBeenCalledTimes(3));
    expect(within(owned).getByRole("button", { name: "View data pack: Server data pack" })).toBeInTheDocument();
    expect(within(owned).getByRole("alert")).toHaveTextContent("Could not read owned packs");
    expect(within(owned).queryByText("No owned data packs yet.")).toBeNull();
    expect(listOrders.mock.calls[2][0]).toEqual(listOrders.mock.calls[1][0]);
    expect(commerce.getDataPackDelivery).not.toHaveBeenCalled();
  });

  test("a paid delivered pack is available immediately inside checkout and forgotten on close", async () => {
    const order: PortalCoinOrder = { ...heldOrder, offer: dataPackOffer, paymentStatus: "captured",
      fulfillment: { status: "delivered", safeCode: null } };
    const commerce = commerceClient({
      previewCheckout: vi.fn(async () => ({ ...availableQuote, offer: dataPackOffer })),
      createOrder: vi.fn(async () => order),
      getDataPackDelivery: vi.fn(async () => ({ orderRef: order.orderRef,
        subscriptionUrl: "https://subscriptions.example.test/s/synthetic-checkout-only",
        usage: { usedBytes: 250, totalBytes: 1000, remainingBytes: 750,
          collectionStatus: "measured" as const, updatedAt: "2026-10-15T00:00:00Z", exhausted: false } }))
    });
    render(createElement(MarketplacePanel, { commerceClient: commerce, locale: "en",
      sessionRef: "portal_session_marketplace", theme: "dark" }));
    fireEvent.click(await screen.findByRole("button", { name: "Buy with Coins: Server data pack" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirm Coins purchase" });
    expect(commerce.getDataPackDelivery).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm payment of 42 Coins" }));
    await within(dialog).findByRole("button", { name: "Copy subscription" });
    expect(within(dialog).queryByRole("button", { name: "Refresh Order" })).toBeNull();
    expect(within(dialog).queryByRole("region", { name: "Coins Order status" })).toBeNull();
    expect(commerce.getDataPackDelivery).toHaveBeenCalledWith({
      sessionRef: "portal_session_marketplace", orderRef: order.orderRef
    });
    await waitFor(() => expect(commerce.listOrders).toHaveBeenCalledTimes(2));
    expect(commerce.createOrder).toHaveBeenCalledTimes(1);
    expect(commerce.rotateDataPackDelivery).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("button", { name: "Copy subscription" })).toBeNull();
  });

  test.each(["pending", "processing", "failed"] as const)(
    "a captured pack with %s fulfillment does not fetch a subscription", async (status) => {
      const order: PortalCoinOrder = { ...heldOrder, offer: dataPackOffer, paymentStatus: "captured",
        fulfillment: status === "failed" ? { status, safeCode: "fulfillment_handler_failed" }
          : { status, safeCode: null } };
      const commerce = commerceClient({
        previewCheckout: vi.fn(async () => ({ ...availableQuote, offer: dataPackOffer })),
        createOrder: vi.fn(async () => order), getOrder: vi.fn(async () => order)
      });
      render(createElement(MarketplacePanel, { commerceClient: commerce, locale: "en",
        sessionRef: "portal_session_marketplace", theme: "dark" }));
      fireEvent.click(await screen.findByRole("button", { name: "Buy with Coins: Server data pack" }));
      const dialog = await screen.findByRole("dialog", { name: "Confirm Coins purchase" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Confirm payment of 42 Coins" }));
      await waitFor(() => expect(commerce.createOrder).toHaveBeenCalledTimes(1));
      expect(commerce.getDataPackDelivery).not.toHaveBeenCalled();
    }
  );

  test("Commerce CSS keeps theme, focus, safe-area, and responsive rules scoped", () => {
    const css = readCommerceCss();
    expect(css).toMatch(
      /\.portal-coins-dialog-theme\s+\.portal-coins-dialog-backdrop\s*\{/
    );
    expect(css).toMatch(
      /\.portal-coins-dialog-theme\s+\.portal-coins-dialog\s*\{/
    );
    expect(css).not.toContain(
      ".portal-v2-shell .portal-coins-dialog-backdrop"
    );
    expect(css).not.toMatch(
      /(^|\n)\.portal-coins-dialog-backdrop\s*\{/
    );
    const darkThemeRule = cssRuleBlock(
      css,
      '.portal-v2-shell[data-portal-theme="dark"]'
    );
    const lightThemeRule = cssRuleBlock(
      css,
      '.portal-v2-shell[data-portal-theme="light"]'
    );
    expect(darkThemeRule).toMatch(
      /--portal-commerce-focus-accent\s*:\s*#20d5e8\s*;/
    );
    expect(lightThemeRule).toMatch(
      /--portal-commerce-focus-accent\s*:\s*#0969da\s*;/
    );
    expect(css).not.toContain("portal-coins-wallet-entry");
    expect(css).toMatch(
      /\.portal-v2-shell \.portal-commerce-layout button:focus-visible\s*\{\s*outline: 3px solid var\(--portal-commerce-focus-accent\);\s*outline-offset: 2px;\s*box-shadow: none;\s*\}/
    );
    expect(css).not.toContain(
      "box-shadow: 0 0 0 3px rgba(32, 213, 232, 0.2)"
    );
    expect(css).toMatch(
      /@media \(min-width: 1101px\)\s*\{\s*\.portal-v2-shell \.portal-marketplace-grid\s*\{\s*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);\s*\}/
    );
    expect(css).toContain("@media (max-width: 720px)");
    expect(css).toContain(`max-height: calc(
    100dvh
    - max(16px, env(safe-area-inset-top))
    - max(16px, env(safe-area-inset-bottom))
  );`);
    expect(css).toContain(`max-height: calc(
      100dvh
      - max(8px, env(safe-area-inset-top))
      - max(8px, env(safe-area-inset-bottom))
    );`);
    expect(css).toContain("env(safe-area-inset-bottom)");
    expect(css).toContain("overflow-y: auto");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain(".portal-coins-dialog button:focus-visible");
  });
});

describe("dashboard marketplace and start-using cards", () => {
  test("renders server catalog offers with the same switch labels as the Marketplace view", async () => {
    const onOpenMarketplace = vi.fn();
    render(createElement(DashboardMarketplaceCard, {
      commerceClient: switchClient(),
      locale: "zh",
      onOpenMarketplace,
      sessionRef: session.sessionRef ?? null
    }));
    expect(await screen.findByRole("heading", { name: "套餐商城" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "续费：基础月卡" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "升级，补差价 5 Coins：进阶月卡" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "去商城" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "续费：基础月卡" }));
    expect(onOpenMarketplace).toHaveBeenCalledTimes(1);
  });

  test("dashboard cards stay buyable with no subscription (S0): unavailable + null reason means ordinary purchase", async () => {
    const noSubscriptionState: PortalPlanSwitchState = {
      current: null,
      pendingSwitch: null,
      offers: [switchBasic, switchPlus].map((offer) => ({
        offerRef: offer.offerRef,
        action: "unavailable",
        chargeUnits: null,
        creditUnits: null,
        effectiveAt: null,
        reasonCode: null
      }))
    };
    render(createElement(DashboardMarketplaceCard, {
      commerceClient: switchClient({
        readPlanSwitchState: vi.fn(async () => noSubscriptionState)
      }),
      locale: "zh",
      onOpenMarketplace: vi.fn(),
      sessionRef: session.sessionRef ?? null
    }));
    expect(await screen.findByRole("heading", { name: "套餐商城" })).toBeInTheDocument();
    const basicButton = await screen.findByRole("button", { name: "使用 Coins 购买：基础月卡" });
    const plusButton = screen.getByRole("button", { name: "使用 Coins 购买：进阶月卡" });
    expect(basicButton).not.toBeDisabled();
    expect(plusButton).not.toBeDisabled();
    expect(screen.queryByText("暂不可切换")).toBeNull();
  });

  test("dashboard disables only the already-scheduled downgrade target (S2)", async () => {
    const scheduledState: PortalPlanSwitchState = {
      current: { offerRef: switchPlus.offerRef, validUntil: switchExpiry },
      pendingSwitch: { toOfferRef: switchBasic.offerRef, effectiveAt: switchExpiry },
      offers: [
        {
          offerRef: switchPlus.offerRef,
          action: "current_renew",
          chargeUnits: 10,
          creditUnits: 20,
          effectiveAt: null,
          reasonCode: null
        },
        {
          offerRef: switchBasic.offerRef,
          action: "unavailable",
          chargeUnits: null,
          creditUnits: null,
          effectiveAt: null,
          reasonCode: "plan_switch_already_scheduled"
        }
      ]
    };
    render(createElement(DashboardMarketplaceCard, {
      commerceClient: switchClient({
        readPlanSwitchState: vi.fn(async () => scheduledState)
      }),
      locale: "zh",
      onOpenMarketplace: vi.fn(),
      sessionRef: session.sessionRef ?? null
    }));
    expect(await screen.findByRole("heading", { name: "套餐商城" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "续费：进阶月卡" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "暂不可切换：基础月卡" })).toBeDisabled();
    expect(screen.getByText("已有待生效的降级，不能再预约一次降级。")).toBeInTheDocument();
  });

  test("dashboard wires the marketplace card and the start-using card opens the start view", async () => {
    // Earlier tests in this file leave a #portal=… hash behind; the
    // dashboard is the initial view only from a clean location.
    window.history.replaceState(null, "", "/");
    render(createElement(UserPortalPage, {
      initialSession: session,
      portalClient: portalClientWithCommerce(switchClient())
    }));
    const navigation = await screen.findByRole("navigation", { name: "用户中心导航" });
    // The default landing view is Start, not the dashboard.
    fireEvent.click(within(navigation).getByRole("button", { name: "概览" }));
    expect(await screen.findByRole("heading", { name: "套餐商城" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "续费：基础月卡" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "启动FlinkVPN" })).toBeInTheDocument();
    expect(screen.getByText("下载客户端，导入订阅链接，即可开始使用。")).toBeInTheDocument();
    expect(screen.getByText("全球加速")).toBeInTheDocument();
    expect(screen.getByText("稳定安全")).toBeInTheDocument();
    expect(screen.getAllByText("多端支持").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "启动FlinkVPN" }));
    const topbar = document.querySelector(".portal-v2-topbar") as HTMLElement;
    await waitFor(() => expect(
      within(topbar).getByRole("heading", { name: "指导中心" })
    ).toBeInTheDocument());
  });
});
