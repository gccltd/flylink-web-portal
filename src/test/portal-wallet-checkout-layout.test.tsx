import { createElement } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { PortalWalletPanel } from "../features/user-portal/wallet/portal-wallet-panel";
import type { PortalWalletReadModel } from "../features/user-portal/wallet/use-portal-wallet-read-model";
import type { PortalRechargeModel } from "../features/user-portal/recharge";

afterEach(cleanup);

const wallet: PortalWalletReadModel = {
  summary: { phase: "ready", value: {
    status: "active", version: 1,
    balances: { paidCoins: 120, bonusCoins: 30, rewardCoins: 5 },
    spendableUnits: 155, heldUnits: 9, pendingUnits: 4,
  } },
  ledger: { phase: "empty", value: [] },
  nextLedgerCursor: null, loadingMoreLedger: false, loadMoreLedgerError: null,
  retrySummary: vi.fn(), retryLedger: vi.fn(), refreshWallet: vi.fn(), loadMoreLedger: vi.fn(),
};

function recharge(overrides: Partial<PortalRechargeModel> = {}): PortalRechargeModel {
  return {
    available: true, dialogOpen: false, activeOrder: null, busy: false, error: null,
    offersState: { status: "ready" },
    offers: [10, 30, 50, 100, 200, 300].map((units) => ({
      offerRef: `layout_offer_${units}`, quoteVersion: 1, paidCoinUnits: units,
      amountMinor: units * 100, currency: "CNY", currencyExponent: 2,
      paymentMethods: ["alipay"],
      bonusCoinUnits: 0,
    })),
    openDialog: vi.fn(), closeDialog: vi.fn(), retryOffers: vi.fn(),
    abandonCreateOrder: vi.fn(),
    createOrder: vi.fn(async () => undefined),
    continueOrderPayment: vi.fn(() => "not_applicable" as const),
    ...overrides,
  };
}

test.each(["zh", "en"] as const)("%s wallet settlement: bonus badge on the tier card and split arrival only for a positive bonus", (locale) => {
  const zh = locale === "zh";
  const model = recharge({
    offers: [10, 30, 50, 100, 200, 300].map((units) => ({
      offerRef: `layout_offer_${units}`, quoteVersion: 1, paidCoinUnits: units,
      amountMinor: units * 100, currency: "CNY", currencyExponent: 2,
      paymentMethods: ["alipay"],
      bonusCoinUnits: units === 30 ? 3 : 0,
    })),
  });
  render(createElement(PortalWalletPanel, { locale, model: wallet, rechargeModel: model, onOpenSupport: vi.fn() }));
  const checkout = document.querySelector(".portal-wallet-recharge__checkout");
  const offers = screen.getByRole("radiogroup", { name: zh ? "Coins 充值档位" : "Coins recharge denominations" });
  const options = within(offers).getAllByRole("radio");
  expect(within(options[1]).getByText(zh ? "送 3 Coins" : "+ 3 bonus Coins")).toBeInTheDocument();
  expect(within(options[0]).queryByText(/送 \d|bonus Coins/)).toBeNull();
  // Default selection is pinned to the 30 tier (#155), which carries
  // the bonus here: the arrival line splits from the first render.
  expect(checkout).toHaveTextContent(zh
    ? "已购 30 + 赠送 3 = 共 33 Coins"
    : "Purchased 30 + bonus 3 = 33 Coins total");
  // A tier without a bonus falls back to the single-line arrival.
  fireEvent.click(options[0]);
  expect(checkout).toHaveTextContent("10 Coins");
  expect(checkout).not.toHaveTextContent(/赠送|bonus/);
});

test.each(["zh", "en"] as const)("%s wallet account overview: 68/32 split regions, tier select, capsule recharge, no provider branding", (locale) => {
  const model = recharge();
  const onOpenSupport = vi.fn();
  render(createElement(PortalWalletPanel, { locale, model: wallet, rechargeModel: model, onOpenSupport }));
  const zh = locale === "zh";
  expect(screen.getByRole("heading", { name: zh ? "钱包余额" : "Wallet balance" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  // Server denominations render as a radio group; picking one creates nothing.
  const offers = screen.getByRole("radiogroup", { name: zh ? "Coins 充值档位" : "Coins recharge denominations" });
  const options = within(offers).getAllByRole("radio");
  expect(options).toHaveLength(6);
  expect(within(options[2]).getByText("50 Coins")).toBeInTheDocument();
  expect(within(options[2]).getByText("¥50.00")).toBeInTheDocument();
  // Default selection is the pinned 30 Coins tier (Yi 2027-01-01),
  // not the catalog's first offer.
  expect(options[1]).toHaveAttribute("aria-checked", "true");
  expect(options[0]).toHaveAttribute("aria-checked", "false");
  fireEvent.click(options[2]);
  expect(options[2]).toHaveAttribute("aria-checked", "true");
  expect(options[2]).toHaveClass("portal-recharge-offer-option--selected");
  expect(model.openDialog).not.toHaveBeenCalled();
  expect(model.createOrder).not.toHaveBeenCalled();
  // Settlement row follows the selected tier's real quote.
  const checkout = document.querySelector(".portal-wallet-recharge__checkout");
  expect(checkout).toHaveTextContent(zh ? "应付金额" : "Amount due");
  expect(checkout).toHaveTextContent("¥50.00");
  expect(checkout).toHaveTextContent(zh ? "预计到账" : "Coins to receive");
  expect(checkout).toHaveTextContent("50 Coins");
  const balance = screen.getByRole("region", { name: zh ? "余额" : "Balance" });
  expect(within(balance).getByText(zh ? "账户正常" : "Account active")).toBeInTheDocument();
  expect(within(balance).getByText("155", { selector: "strong" })).toBeInTheDocument();
  const amounts = balance.querySelector(".portal-wallet-balance-grid");
  expect(amounts?.children).toHaveLength(4);
  expect(amounts?.children[0]).toHaveTextContent("120");
  expect(amounts?.children[1]).toHaveTextContent("30");
  expect(amounts?.children[2]).toHaveTextContent("5");
  expect(amounts?.children[3]).toHaveTextContent(zh ? "9订单预留" : "9Order reserved");
  // Composition bar: shares of paid+bonus+reward only (120/30/5 of 155).
  const composition = balance.querySelector(".portal-wallet-composition");
  const segments = composition?.querySelectorAll(".portal-wallet-composition__segment");
  expect(segments).toHaveLength(3);
  expect((segments?.[0] as HTMLElement).style.width).toBe(`${(120 / 155) * 100}%`);
  expect((segments?.[1] as HTMLElement).style.width).toBe(`${(30 / 155) * 100}%`);
  expect((segments?.[2] as HTMLElement).style.width).toBe(`${(5 / 155) * 100}%`);
  expect(balance.querySelector(".portal-wallet-pending-note")).toHaveTextContent(zh ? /待确认奖励：4/ : /Pending rewards: 4/);
  const activity = screen.getByRole("region", { name: zh ? "交易记录" : "Transactions" });
  const guide = screen.getByRole("complementary", { name: zh ? "钱包使用指南" : "Wallet guide" });
  const rechargeRegion = screen.getByRole("region", { name: zh ? "充值 Coins" : "Recharge Coins" });
  // Left column owns balance/recharge/activity; the guide sits in the rail.
  const main = document.querySelector(".portal-wallet-overview__main");
  const rail = document.querySelector(".portal-wallet-overview__rail");
  expect(main?.contains(balance)).toBe(true);
  expect(main?.contains(rechargeRegion)).toBe(true);
  expect(main?.contains(activity)).toBe(true);
  expect(rail?.contains(guide)).toBe(true);
  expect(balance.compareDocumentPosition(rechargeRegion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(rechargeRegion.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // No payment-provider branding anywhere on the wallet surface.
  expect(document.body).not.toHaveTextContent(/支付宝|Alipay|微信支付|WeChat Pay|PayPal/i);
  expect(document.querySelector('img[src*="alipay"]')).toBeNull();
  // One capsule button creates exactly one order for the selected tier,
  // even on a double click in the same tick.
  const submit = screen.getByRole("button", { name: zh ? "立即充值" : "Recharge now" });
  expect(submit).toHaveClass("portal-wallet-recharge__submit");
  fireEvent.click(submit);
  fireEvent.click(submit);
  expect(model.openDialog).toHaveBeenCalledTimes(1);
  expect(model.createOrder).toHaveBeenCalledExactlyOnceWith("layout_offer_50");
  expect(vi.mocked(model.openDialog).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(model.createOrder).mock.invocationCallOrder[0]);
  // Support summon delegates to the caller (global popup / support view).
  fireEvent.click(screen.getByRole("button", { name: zh ? "联系支持中心" : "Contact support center" }));
  expect(onOpenSupport).toHaveBeenCalledTimes(1);
});

test.each([
  ["zh", "frozen", "已冻结"], ["en", "frozen", "Frozen"],
  ["zh", "closed", "已关闭"], ["en", "closed", "Closed"],
  ["zh", "not_created", "待首次入账"], ["en", "not_created", "Awaiting first credit"],
] as const)("%s preserves visible feedback for a %s wallet", (locale, status, label) => {
  const current: PortalWalletReadModel = {
    ...wallet,
    summary: { phase: "ready", value: {
      status, version: 1, balances: { paidCoins: 0, bonusCoins: 0, rewardCoins: 0 },
      spendableUnits: 0, heldUnits: 0, pendingUnits: 0,
    } },
  };
  render(createElement(PortalWalletPanel, { locale, model: current }));
  const balance = screen.getByRole("region", { name: locale === "zh" ? "余额" : "Balance" });
  expect(within(balance).getByRole("status")).toHaveTextContent(label);
  expect(within(balance).getByText(label)).toBeVisible();
});

test("unknown creation keeps tiers visible but disabled beside confirm and abandon entries", () => {
  const model = recharge({ unresolvedCreateOfferRef: "layout_offer_30", error: "create_unknown" });
  render(createElement(PortalWalletPanel, { locale: "zh", model: wallet, rechargeModel: model }));
  const offers = screen.getByRole("radiogroup", { name: "Coins 充值档位" });
  const options = within(offers).getAllByRole("radio");
  expect(options).toHaveLength(6);
  for (const option of options) {
    expect(option).toBeDisabled();
    fireEvent.click(option);
  }
  const submit = screen.getByRole("button", { name: "立即充值" });
  expect(submit).toBeDisabled();
  fireEvent.click(submit);
  expect(screen.getByText(/未付款可放弃本次重新充值/)).toBeInTheDocument();
  expect(screen.getByText(/若已经付款，请勿重复支付/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "确认本次充值订单" }));
  expect(model.openDialog).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "放弃本次，重新充值" }));
  expect(model.abandonCreateOrder).toHaveBeenCalledTimes(1);
  expect(model.createOrder).not.toHaveBeenCalled();
});

test("busy wallet cannot open a second create attempt from tiers or the capsule", () => {
  const model = recharge({ busy: true });
  render(createElement(PortalWalletPanel, { locale: "en", model: wallet, rechargeModel: model }));
  const offers = screen.getByRole("radiogroup", { name: "Coins recharge denominations" });
  for (const option of within(offers).getAllByRole("radio")) {
    expect(option).toBeDisabled();
    fireEvent.click(option);
  }
  const submit = screen.getByRole("button", { name: "Creating order…" });
  expect(submit).toBeDisabled();
  fireEvent.click(submit);
  expect(model.openDialog).not.toHaveBeenCalled();
  expect(model.createOrder).not.toHaveBeenCalled();
});

test("zero balance keeps a neutral composition track and asset guide opens the shared rules", () => {
  const zero: PortalWalletReadModel = {
    ...wallet,
    summary: { phase: "ready", value: {
      status: "active", version: 1,
      balances: { paidCoins: 0, bonusCoins: 0, rewardCoins: 0 },
      spendableUnits: 0, heldUnits: 0, pendingUnits: null,
    } },
  };
  render(createElement(PortalWalletPanel, { locale: "zh", model: zero, rechargeModel: recharge() }));
  const composition = document.querySelector(".portal-wallet-composition");
  expect(composition).not.toBeNull();
  expect(composition?.querySelectorAll(".portal-wallet-composition__segment")).toHaveLength(0);
  expect(document.querySelector(".portal-wallet-pending-note")).toHaveTextContent(/待确认奖励：—/);
  // 资产说明 opens the first guide rule (same rules source, no second copy).
  fireEvent.click(screen.getByRole("button", { name: "资产说明" }));
  const rule = screen.getByRole("button", { name: /Coins 资产说明/ });
  expect(rule).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText(/已购 Coins 通过充值获得/)).toBeInTheDocument();
});

test("only-bonus balance fills the composition bar with the bonus segment alone", () => {
  const bonusOnly: PortalWalletReadModel = {
    ...wallet,
    summary: { phase: "ready", value: {
      status: "active", version: 1,
      balances: { paidCoins: 0, bonusCoins: 40, rewardCoins: 0 },
      spendableUnits: 40, heldUnits: 0, pendingUnits: 0,
    } },
  };
  render(createElement(PortalWalletPanel, { locale: "zh", model: bonusOnly }));
  const segments = document.querySelectorAll(".portal-wallet-composition__segment");
  expect(segments).toHaveLength(1);
  expect(segments[0]).toHaveClass("portal-wallet-composition__segment--bonus");
  expect((segments[0] as HTMLElement).style.width).toBe("100%");
});

test("six tiers + bottom settlement: WeChat option only exists on 30/50 tiers, never greyed", () => {
  const selectPaymentMethod = vi.fn((method: string) => {
    (model as { selectedPaymentMethod?: string }).selectedPaymentMethod = method;
  });
  const model = recharge({
    offers: [10, 30, 50, 100, 200, 300].map((units) => ({
      offerRef: `layout_offer_${units}`, quoteVersion: 1, paidCoinUnits: units,
      amountMinor: units * 100, currency: "CNY", currencyExponent: 2,
      paymentMethods: units === 30 || units === 50
        ? ["alipay", "wechat_pay"] as const
        : ["alipay"] as const,
      bonusCoinUnits: 0,
    })),
    selectedPaymentMethod: "alipay",
    selectPaymentMethod,
  });
  const view = () => createElement(PortalWalletPanel, { locale: "zh" as const, model: wallet, rechargeModel: model });
  const { rerender } = render(view());
  // The default tier is the pinned 30 Coins tier (Yi 2027-01-01),
  // which offers both channels, so the switch is present from the
  // start. Pick 10 — Alipay-only in the projection — and there is
  // no channel switch at all, and no WeChat option anywhere in the
  // DOM.
  const tiers = screen.getByRole("radiogroup", { name: "Coins 充值档位" });
  fireEvent.click(within(tiers).getAllByRole("radio")[0]);
  expect(screen.queryByRole("radiogroup", { name: "支付方式" })).not.toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: /微信支付/ })).not.toBeInTheDocument();
  // Pick 30: the switch appears with both real channel icons and
  // WeChat can be selected.
  fireEvent.click(within(tiers).getAllByRole("radio")[1]);
  const group = screen.getByRole("radiogroup", { name: "支付方式" });
  const alipay = within(group).getByRole("radio", { name: /支付宝/ });
  const wechat = within(group).getByRole("radio", { name: /微信支付/ });
  expect(alipay).toHaveAttribute("aria-checked", "true");
  expect(alipay.querySelector("img")).toHaveAttribute("src", "/payment-alipay-icon.png");
  expect(wechat).not.toBeDisabled();
  expect(wechat.querySelector("img")).toHaveAttribute("src", "/payment-wechat-pay-icon.svg");
  fireEvent.click(wechat);
  rerender(view());
  expect(within(group).getByRole("radio", { name: /微信支付/ })).toHaveAttribute("aria-checked", "true");
  // Back to 10: the WeChat option vanishes again and the selection
  // silently falls back to Alipay; bottom settlement still follows
  // the tier.
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Coins 充值档位" })).getAllByRole("radio")[0]);
  rerender(view());
  expect(screen.queryByRole("radiogroup", { name: "支付方式" })).not.toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: /微信支付/ })).not.toBeInTheDocument();
  expect(model.selectedPaymentMethod).toBe("alipay");
  expect(selectPaymentMethod.mock.calls
    .filter((call) => call[0] === "alipay")).toHaveLength(1);
  expect(document.querySelector(".portal-wallet-recharge__checkout")).toHaveTextContent("¥10.00");
  expect(screen.getByRole("button", { name: "立即充值" })).toBeInTheDocument();
});
