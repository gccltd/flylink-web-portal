import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, test, vi } from "vitest";
import * as recharge from "../features/user-portal/recharge";
import type { PortalRechargeModel, PortalRechargeOrder } from "../features/user-portal/recharge";
import { resolvePortalRechargeDetailsPlacement } from "../features/user-portal/recharge/portal-recharge-details-placement";

vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async () => "data:image/png;base64,cXJjb2Rl") } }));

import QRCode from "qrcode";

afterEach(cleanup);

function model(order: PortalRechargeOrder | null = null): PortalRechargeModel {
  return { available: true, dialogOpen: true, offersState: { status: "ready" },
    offers: [10, 30, 50, 100, 200, 300].map(units => ({ offerRef: `layout_coins_${units}`,
      quoteVersion: 1, paidCoinUnits: units, amountMinor: units * 100, currency: "CNY",
      currencyExponent: 2, paymentMethods: ["alipay"], bonusCoinUnits: 0 })),
    activeOrder: order, busy: false, error: null, openDialog: vi.fn(), closeDialog: vi.fn(),
    retryOffers: vi.fn(), createOrder: vi.fn(async () => undefined),
    continueOrderPayment: vi.fn(() => "redirected" as const), retryCreateOrder: vi.fn(async () => undefined),
    abandonCreateOrder: vi.fn() };
}
function order(status: PortalRechargeOrder["status"] = "entry_ready"): PortalRechargeOrder {
  return { orderRef: "layout_payment_order_long_private_reference_001", offerRef: "layout_coins_30",
    quoteVersion: 1, expectedPaidCoinUnits: 30, expectedBonusCoinUnits: 0, amountMinor: 3000, currency: "CNY", currencyExponent: 2,
    adapterKey: "xsd_v1", paymentMethod: "alipay", status, providerOrderRef: null,
    nextAction: { type: "redirect", url: "https://checkout.example.test/synthetic", expiresAt: "2030-01-01T00:00:00.000Z" },
    walletOperationRef: null, walletLotRef: null, expiresAt: "2030-01-01T00:00:00.000Z",
    createdAt: "2026-09-06T00:00:00.000Z", updatedAt: "2026-09-06T00:00:00.000Z" };
}

describe("shared recharge offers", () => {
  test("removes only compact Alipay-only chips while retaining the named payment action", () => {
    const current = model();
    const { rerender } = render(<recharge.PortalRechargeOffers compact locale="zh" model={current} />);
    expect(screen.queryAllByText("支付宝", { exact: true })).toHaveLength(0);
    expect(screen.getAllByRole("button", { name: /^支付宝支付/ })).toHaveLength(6);
    rerender(<recharge.PortalRechargeOffers locale="zh" model={current} />);
    expect(screen.getAllByText("支付宝", { exact: true })).toHaveLength(6);
  });
  test("preserves multi-method and non-Alipay method information in compact cards", () => {
    const current = model();
    current.offers[1].paymentMethods = ["alipay", "wechat_pay"];
    current.offers[2].paymentMethods = ["paypal"];
    render(<recharge.PortalRechargeOffers compact locale="en" model={current} />);
    const cards = screen.getAllByRole("listitem");
    expect(within(cards[1]).getByText("Alipay", { exact: true })).toBeVisible();
    expect(within(cards[1]).getByText("WeChat Pay", { exact: true })).toBeVisible();
    expect(within(cards[2]).getByText("PayPal", { exact: true })).toBeVisible();
    expect(within(cards[1]).getByRole("button")).toHaveTextContent("Create order and pay");
    expect(within(cards[2]).getByRole("button")).toHaveTextContent("Create order and pay");
  });
  test("renders the six server denominations inline and delegates selection without creating twice", () => {
    const current = model(); const onChoose = vi.fn();
    render(<recharge.PortalRechargeOffers locale="zh" model={current} onChoose={onChoose} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    const cards = screen.getAllByRole("listitem");
    expect(cards).toHaveLength(6);
    const button = within(cards[1]).getByRole("button", { name: "支付宝支付 30 Coins，CNY 30.00，第 2 个档位" });
    expect(button).toHaveTextContent("支付宝支付");
    expect(button.querySelector("img")).toHaveAttribute("src", "/payment-alipay-icon.png");
    fireEvent.click(button);
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("layout_coins_30");
    expect(current.createOrder).not.toHaveBeenCalled();
  });
  test("keeps default model dispatch and generic labels for multi-method offers", () => {
    const current = model(); current.offers[1].paymentMethods = ["alipay", "wechat_pay"];
    render(<recharge.PortalRechargeOffers locale="zh" model={current} />);
    const first = screen.getAllByRole("listitem")[1];
    const button = within(first).getByRole("button");
    expect(button).toHaveTextContent("创建订单并支付");
    expect(button.querySelector("img")).toBeNull();
    fireEvent.click(button);
    expect(current.createOrder).toHaveBeenCalledExactlyOnceWith("layout_coins_30");
  });
  test("wechat only on 30/50: other amounts alipay-only with bilingual note", () => {
    const current = model();
    for (const offer of current.offers) offer.paymentMethods = ["alipay", "wechat_pay"];
    const { rerender } = render(<recharge.PortalRechargeOffers compact locale="zh" model={current} />);
    expect(screen.getByText("微信支付仅支持30/50元，其他金额请使用支付宝。")).toBeVisible();
    const cards = screen.getAllByRole("listitem");
    // 10/100/200/300: no WeChat chip, Alipay action; 30/50 keep WeChat.
    for (const index of [0, 3, 4, 5]) {
      expect(within(cards[index]).queryByText("微信支付", { exact: true })).toBeNull();
      expect(within(cards[index]).getByRole("button")).toHaveTextContent("支付宝支付");
    }
    for (const index of [1, 2]) {
      expect(within(cards[index]).getByText("微信支付", { exact: true })).toBeVisible();
    }
    rerender(<recharge.PortalRechargeOffers compact locale="en" model={current} />);
    expect(screen.getByText(/WeChat Pay is available for ¥30 \/ ¥50 only/)).toBeVisible();
  });
  test("wallet select grid shows the bonus badge and label only on tiers with a positive bonus", () => {
    const current = model();
    current.offers[1].bonusCoinUnits = 3;
    render(<recharge.PortalRechargeOffers variant="select" locale="zh" model={current} />);
    const options = screen.getAllByRole("radio");
    expect(options).toHaveLength(6);
    expect(within(options[1]).getByText("送 3 Coins")).toBeVisible();
    expect(options[1]).toHaveAttribute("aria-label", "选择 30 Coins，¥30.00，赠送 3 Coins，第 2 个档位");
    expect(within(options[0]).queryByText(/送 \d/)).toBeNull();
    expect(options[0]).toHaveAttribute("aria-label", "选择 10 Coins，¥10.00，第 1 个档位");
  });
  test("wallet select grid never carries the wechat note; the dialog variant keeps it", () => {
    const current = model();
    for (const offer of current.offers) offer.paymentMethods = ["alipay", "wechat_pay"];
    const { rerender } = render(
      <recharge.PortalRechargeOffers variant="select" locale="zh" model={current} />,
    );
    // Yi 2027-01-01 removed both hint lines from the wallet page:
    // the select grid renders no rule note whatever the catalog.
    expect(screen.queryByText(/微信支付仅支持/)).toBeNull();
    rerender(
      <recharge.PortalRechargeOffers variant="select" locale="zh" model={model()} />,
    );
    expect(screen.queryByText(/微信支付仅支持/)).toBeNull();
    // The pay variant (recharge dialog) is a different surface and
    // keeps the note.
    rerender(<recharge.PortalRechargeOffers locale="zh" model={current} />);
    expect(screen.getByText("微信支付仅支持30/50元，其他金额请使用支付宝。")).toBeVisible();
  });
  test("keeps denominations visible but disabled while the original create result is unresolved", () => {
    const current = { ...model(), unresolvedCreateOfferRef: "layout_coins_30", error: "create_unknown" as const };
    render(<recharge.PortalRechargeOffers locale="zh" model={current} />);
    expect(screen.getByRole("list", { name: "Coins 充值档位" })).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: /^支付宝支付/ });
    expect(buttons).toHaveLength(6);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      fireEvent.click(button);
    }
    expect(current.createOrder).not.toHaveBeenCalled();
  });
  test("all inline payment buttons remain disabled and announce busy while creating", () => {
    const current = { ...model(), busy: true };
    render(<recharge.PortalRechargeOffers locale="zh" model={current} />);
    for (const button of screen.getAllByRole("button")) {
      expect(button).toBeDisabled(); expect(button).toHaveAttribute("aria-busy", "true"); fireEvent.click(button);
    }
    expect(current.createOrder).not.toHaveBeenCalled();
  });
});

describe("compact recharge checkout", () => {
  test("shows the payment amount, Coins capsule and exact handoff copy with order details collapsed", () => {
    const active = order(); const current = model(active);
    render(<recharge.PortalRechargeDialog locale="zh" model={current} />);
    expect(screen.getByText("¥30.00")).toHaveClass("portal-recharge-checkout__amount");
    expect(screen.getByText("充值 30 Coins")).toBeVisible();
    expect(screen.getByText("请使用支付宝扫描二维码完成支付")).toBeVisible();
    expect(screen.queryByText(/第三方收银台/)).toBeNull();
    expect(screen.queryByText(active.orderRef)).toBeNull();
    const reveal = screen.getByRole("button", { name: "订单详情" });
    expect(reveal).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(reveal);
    expect(screen.getByText(active.orderRef)).toBeVisible();
    const details = document.getElementById("portal-recharge-order-details");
    expect(details).not.toBeNull();
    for (const label of ["支付金额", "充值 Coins", "支付方式", "创建时间", "订单有效期", "订单状态"]) {
      expect(within(details!).getByText(label)).toBeVisible();
    }
    expect(within(details!).getByText("¥30.00")).toBeVisible();
    expect(within(details!).getByText("30 Coins")).toBeVisible();
    // No adapter or internal identifiers leak into the details.
    expect(screen.queryByText("xsd_v1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "订单详情" }));
    expect(screen.queryByText(active.orderRef)).toBeNull();
  });
  test("copies the order number from the expanded order details", async () => {
    const active = order(); const current = model(active);
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<recharge.PortalRechargeDialog locale="zh" model={current} />);
    fireEvent.click(screen.getByRole("button", { name: "订单详情" }));
    fireEvent.click(screen.getByRole("button", { name: "复制" }));
    await screen.findByRole("button", { name: "已复制" });
    expect(writeText).toHaveBeenCalledExactlyOnceWith(active.orderRef);
    expect(current.createOrder).not.toHaveBeenCalled();
  });
  test("counts down the server expiry in the waiting card", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-09-06T00:00:00.000Z"));
      const deadline = new Date(Date.now() + 899_000).toISOString();
      const active = { ...order(), expiresAt: deadline,
        nextAction: { ...order().nextAction!, expiresAt: deadline } };
      render(<recharge.PortalRechargeDialog locale="zh" model={model(active)} />);
      expect(screen.getByText("14:59")).toBeVisible();
      expect(screen.getByText("订单有效期")).toBeVisible();
      await act(async () => { vi.advanceTimersByTime(1000); });
      expect(screen.getByText("14:58")).toBeVisible();
      expect(screen.queryByText("14:59")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  test("shows the entry as expired once the server deadline passes without closing the order", () => {
    const active = { ...order(), expiresAt: "2020-01-01T00:00:00.000Z",
      nextAction: { ...order().nextAction!, expiresAt: "2020-01-01T00:00:00.000Z" } };
    render(<recharge.PortalRechargeDialog locale="zh" model={model(active)} />);
    expect(screen.getByText("已过期")).toBeVisible();
    expect(screen.getByText("支付入口已过期，正在确认订单状态，请勿重复支付。")).toBeVisible();
    expect(screen.queryByRole("button", { name: /打开支付宝支付|继续支付/ })).toBeNull();
  });
  test("shows the Coins capsule and the payment assurance footer in the checkout", () => {
    render(<recharge.PortalRechargeDialog locale="zh" model={model(order())} />);
    expect(screen.getByText("充值 30 Coins")).toBeVisible();
    expect(screen.getByText("支付安全保障")).toBeVisible();
    expect(screen.getByText("实际支付结果及 Coins 到账状态以系统为准")).toBeVisible();
  });
  test("splits the capsule and details when the order pinned a bonus", () => {
    const active = { ...order(), expectedBonusCoinUnits: 3 };
    render(<recharge.PortalRechargeDialog locale="zh" model={model(active)} />);
    expect(screen.getByText("充值 30 + 赠送 3 Coins")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "订单详情" }));
    const details = document.getElementById("portal-recharge-order-details");
    expect(details).not.toBeNull();
    expect(within(details!).getByText("赠送 Coins")).toBeVisible();
    expect(within(details!).getByText("3 Coins")).toBeVisible();
  });
  test("keeps the plain capsule and no bonus row when the order pinned no bonus", () => {
    render(<recharge.PortalRechargeDialog locale="zh" model={model(order())} />);
    expect(screen.getByText("充值 30 Coins")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "订单详情" }));
    const details = document.getElementById("portal-recharge-order-details");
    expect(details).not.toBeNull();
    expect(within(details!).queryByText("赠送 Coins")).toBeNull();
  });
  test("splits the building summary capsule from the selected offer bonus", () => {
    const current = { ...model(), busy: true };
    const selectedOffer = { ...current.offers[1], bonusCoinUnits: 3 };
    render(<recharge.PortalRechargeDialog locale="zh" model={current} selectedOffer={selectedOffer} />);
    expect(screen.getByText("充值 30 + 赠送 3 Coins")).toBeVisible();
  });
  test("offers a Done action on the credited order that closes without cancelling", () => {
    const current = model(order("credited"));
    render(<recharge.PortalRechargeDialog locale="zh" model={current} />);
    expect(screen.getByText("充值已到账")).toBeVisible();
    const done = screen.getByRole("button", { name: "完成" });
    fireEvent.click(done);
    expect(current.closeDialog).toHaveBeenCalledTimes(1);
    expect(current.createOrder).not.toHaveBeenCalled();
  });
  test("shows the payment QR code directly in the dialog with the button as fallback", async () => {
    const active = order(); const current = model(active);
    render(<recharge.PortalRechargeDialog locale="zh" model={current} />);
    const qr = await screen.findByRole("img", { name: "支付宝收款码" });
    expect(qr).toHaveAttribute("src", "data:image/png;base64,cXJjb2Rl");
    expect(screen.getByText("支付宝扫码支付")).toBeVisible();
    expect(document.querySelector(".portal-recharge-checkout__qr-logo img"))
      .toHaveAttribute("src", "/payment-alipay-icon.png");
    expect(document.querySelector(".portal-recharge-checkout__qr-title img"))
      .toHaveAttribute("src", "/payment-alipay-icon.png");
    expect(screen.getByText("打开支付宝，使用「扫一扫」完成付款")).toBeVisible();
    expect(screen.getByRole("button", { name: "打开支付宝支付，继续本次充值" })).toBeVisible();
    expect(current.continueOrderPayment).not.toHaveBeenCalled();
  });
  test("encodes the aggregate URL in the QR while copy stays on the chosen channel", async () => {
    const aggregateUrl =
      "https://agent-control.flinkvpn.com/pay/recharge/layout_payment_order_001?t=synthetic-hmac";
    const active: PortalRechargeOrder = {
      ...order(),
      paymentMethod: "wechat_pay",
      nextAction: { ...order().nextAction!, aggregateUrl },
    };
    const current = model(active);
    render(<recharge.PortalRechargeDialog locale="zh" model={current} />);
    const qr = await screen.findByRole("img", { name: "微信收款码" });
    expect(qr).toHaveAttribute("src", "data:image/png;base64,cXJjb2Rl");
    expect(QRCode.toDataURL).toHaveBeenCalledWith(
      aggregateUrl,
      expect.objectContaining({ errorCorrectionLevel: "H" }),
    );
    expect(screen.getByText("微信扫码支付")).toBeVisible();
    expect(screen.getByText("请使用微信扫描二维码完成支付")).toBeVisible();
    expect(screen.getByText("打开微信，使用「扫一扫」完成付款")).toBeVisible();
    expect(screen.getByRole("dialog").textContent).not.toContain("支付宝");
    const pay = screen.getByRole("button", { name: "打开微信支付，继续本次充值" });
    expect(pay).toHaveTextContent("打开微信支付");
    expect(pay.querySelector("img")).toHaveAttribute("src", "/payment-wechat-pay-icon.svg");
    expect(document.querySelector(".portal-recharge-checkout__qr-logo img"))
      .toHaveAttribute("src", "/payment-wechat-pay-icon.svg");
    expect(document.querySelector(".portal-recharge-checkout__qr-title img"))
      .toHaveAttribute("src", "/payment-wechat-pay-icon.svg");
    fireEvent.click(pay);
    expect(current.continueOrderPayment).toHaveBeenCalledExactlyOnceWith(active);
    expect(current.createOrder).not.toHaveBeenCalled();
  });
  test("falls back to the provider URL QR for a WeChat order without an aggregate URL", async () => {
    const active: PortalRechargeOrder = { ...order(), paymentMethod: "wechat_pay" };
    render(<recharge.PortalRechargeDialog locale="zh" model={model(active)} />);
    expect(await screen.findByRole("img", { name: "微信收款码" })).toBeVisible();
    expect(QRCode.toDataURL).toHaveBeenCalledWith(
      active.nextAction!.url,
      expect.objectContaining({ errorCorrectionLevel: "H" }),
    );
    expect(screen.getByText("微信扫码支付")).toBeVisible();
    expect(screen.getByText("请使用微信扫描二维码完成支付")).toBeVisible();
    expect(screen.getByRole("button", { name: "打开微信支付，继续本次充值" })).toBeVisible();
  });
  test("continues the exact existing Alipay order without creating or settling an order", () => {
    const active = order(); const current = model(active);
    render(<recharge.PortalRechargeDialog locale="zh" model={current} />);
    const pay = screen.getByRole("button", { name: "打开支付宝支付，继续本次充值" });
    expect(pay).toHaveTextContent("打开支付宝支付");
    expect(pay.querySelector("img")).toHaveAttribute("src", "/payment-alipay-icon.png");
    expect(current.continueOrderPayment).not.toHaveBeenCalled();
    fireEvent.click(pay);
    expect(current.continueOrderPayment).toHaveBeenCalledExactlyOnceWith(active);
    expect(current.createOrder).not.toHaveBeenCalled();
  });
  test("busy keeps both existing-order payment and close controls disabled", () => {
    const current = { ...model(order()), busy: true };
    render(<recharge.PortalRechargeDialog locale="zh" model={current} />);
    const pay = screen.getByRole("button", { name: "打开支付宝支付，继续本次充值" });
    expect(pay).toBeDisabled();
    expect(pay).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "关闭" })).toBeDisabled();
    fireEvent.click(pay);
    expect(current.continueOrderPayment).not.toHaveBeenCalled();
    expect(current.createOrder).not.toHaveBeenCalled();
  });
  test.each(["created", "pending", "payment_verified", "credited", "failed_no_charge", "reconciliation_required", "expired"] as const)(
    "%s never presents a payment CTA", status => {
      render(<recharge.PortalRechargeDialog locale="zh" model={model(order(status))} />);
      expect(screen.queryByRole("button", { name: /继续支付|支付宝支付/ })).toBeNull();
    });
  test("expired redirect deadlines and missing next actions cannot continue payment", () => {
    const active = order(); active.nextAction = { ...active.nextAction!, expiresAt: "2020-01-01T00:00:00.000Z" };
    const { rerender } = render(<recharge.PortalRechargeDialog locale="zh" model={model(active)} />);
    expect(screen.queryByRole("button", { name: /继续支付|支付宝支付/ })).toBeNull();
    rerender(<recharge.PortalRechargeDialog locale="zh" model={model({ ...order(), nextAction: null })} />);
    expect(screen.queryByRole("button", { name: /继续支付|支付宝支付/ })).toBeNull();
  });
  test("shows only the chosen denomination while an inline order is being created", () => {
    const current = { ...model(), busy: true };
    const selectedOffer = current.offers[1];
    render(<recharge.PortalRechargeDialog locale="zh" model={current} selectedOffer={selectedOffer} />);
    expect(screen.getByRole("dialog")).toHaveClass("portal-recharge-dialog--checkout");
    expect(screen.getByText(`充值 ${selectedOffer.paidCoinUnits} Coins`)).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("正在创建充值订单");
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("button", { name: /支付宝支付|继续支付/ })).toBeNull();
    expect(current.createOrder).not.toHaveBeenCalled();
  });
  test("preserves unknown-create recovery without new offers or payment actions", () => {
    const current = { ...model(), unresolvedCreateOfferRef: "layout_coins_30", error: "create_unknown" as const };
    render(<recharge.PortalRechargeDialog locale="zh" model={current} />);
    expect(screen.getByRole("alert")).toHaveTextContent("不要重新创建或重复支付");
    expect(screen.getByText(/未付款可放弃本次并重新充值/)).toBeInTheDocument();
    expect(screen.getByText(/若已经付款，请勿放弃后重复支付/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认本次充值订单" }));
    expect(current.retryCreateOrder).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "放弃本次，重新充值" }));
    expect(current.abandonCreateOrder).toHaveBeenCalledOnce();
    expect(current.createOrder).not.toHaveBeenCalled();
    expect(screen.queryByRole("list")).toBeNull();
  });
  test("shows the WeChat QR without an open button for a native weixin entry", async () => {
    const weixinUrl = "weixin://wxpay/bizpayurl?pr=synthetic-pr-token";
    const active: PortalRechargeOrder = {
      ...order(), paymentMethod: "wechat_pay",
      nextAction: { type: "redirect", url: weixinUrl, expiresAt: "2030-01-01T00:00:00.000Z" },
    };
    render(<recharge.PortalRechargeDialog locale="zh" model={model(active)} />);
    expect(await screen.findByAltText("微信收款码")).toBeInTheDocument();
    expect(vi.mocked(QRCode.toDataURL)).toHaveBeenCalledWith(
      weixinUrl, expect.objectContaining({ width: 224 }),
    );
    expect(screen.getByText("微信扫码支付")).toBeVisible();
    expect(screen.queryByRole("button", { name: /打开微信支付/ })).toBeNull();
  });
  test("prefers the aggregate QR and keeps the open button when both entries exist", async () => {
    const aggregateUrl =
      "https://agent-control.flinkvpn.com/pay/recharge/layout_payment_order_1?t=synthetic-hmac";
    const active: PortalRechargeOrder = {
      ...order(), paymentMethod: "wechat_pay",
      nextAction: {
        type: "redirect",
        url: "weixin://wxpay/bizpayurl?pr=synthetic-pr-token",
        expiresAt: "2030-01-01T00:00:00.000Z",
        aggregateUrl,
      },
    };
    render(<recharge.PortalRechargeDialog locale="zh" model={model(active)} />);
    expect(await screen.findByAltText("微信收款码")).toBeInTheDocument();
    expect(screen.getByRole("dialog").textContent).not.toContain("支付宝");
    expect(vi.mocked(QRCode.toDataURL)).toHaveBeenCalledWith(
      aggregateUrl, expect.objectContaining({ width: 224 }),
    );
    expect(screen.getByRole("button", { name: /打开微信支付/ })).toBeEnabled();
  });

  test("an Alipay order with an aggregate QR never mentions WeChat anywhere", async () => {
    const aggregateUrl =
      "https://agent-control.flinkvpn.com/pay/recharge/layout_payment_order_002?t=synthetic-hmac";
    const active: PortalRechargeOrder = {
      ...order(), amountMinor: 1000, expectedPaidCoinUnits: 10,
      nextAction: { ...order().nextAction!, aggregateUrl },
    };
    render(<recharge.PortalRechargeDialog locale="zh" model={model(active)} />);
    expect(await screen.findByRole("img", { name: "支付宝收款码" })).toBeVisible();
    expect(QRCode.toDataURL).toHaveBeenCalledWith(
      aggregateUrl, expect.objectContaining({ errorCorrectionLevel: "H" }),
    );
    expect(screen.getByText("支付宝扫码支付")).toBeVisible();
    expect(screen.getByText("请使用支付宝扫描二维码完成支付")).toBeVisible();
    expect(screen.getByText("打开支付宝，使用「扫一扫」完成付款")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "订单详情" }));
    expect(screen.getByRole("dialog").textContent).not.toContain("微信");
  });
  test("a WeChat order never mentions Alipay, order details included", async () => {
    const active: PortalRechargeOrder = { ...order(), paymentMethod: "wechat_pay" };
    render(<recharge.PortalRechargeDialog locale="zh" model={model(active)} />);
    expect(await screen.findByRole("img", { name: "微信收款码" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "订单详情" }));
    expect(screen.getByRole("dialog").textContent).not.toContain("支付宝");
  });
});

describe("order details overlay placement", () => {
  test("drops down when the panel fits below the trigger row", () => {
    expect(resolvePortalRechargeDetailsPlacement({
      triggerTop: 400, triggerBottom: 446, viewportHeight: 900, panelHeight: 320,
    })).toEqual({ placement: "bottom", availableHeight: 434 });
    // An exact fit below still drops down.
    expect(resolvePortalRechargeDetailsPlacement({
      triggerTop: 414, triggerBottom: 460, viewportHeight: 800, panelHeight: 320,
    })).toEqual({ placement: "bottom", availableHeight: 320 });
  });
  test("flips up when below is too tight and above is roomier", () => {
    expect(resolvePortalRechargeDetailsPlacement({
      triggerTop: 700, triggerBottom: 746, viewportHeight: 800, panelHeight: 320,
    })).toEqual({ placement: "top", availableHeight: 680 });
  });
  test("takes the roomier side when neither side fits the whole panel", () => {
    expect(resolvePortalRechargeDetailsPlacement({
      triggerTop: 200, triggerBottom: 246, viewportHeight: 500, panelHeight: 320,
    })).toEqual({ placement: "bottom", availableHeight: 234 });
    expect(resolvePortalRechargeDetailsPlacement({
      triggerTop: 300, triggerBottom: 346, viewportHeight: 500, panelHeight: 320,
    })).toEqual({ placement: "top", availableHeight: 280 });
  });

  // jsdom has no layout: stand in for the trigger row's viewport
  // position. The panel measures 0 there, so the component's height
  // estimate (320) drives the decision, as before first measure.
  function mockTriggerRect(position: { top: number; bottom: number }) {
    return vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const isTrigger = this.tagName === "BUTTON"
          && (this.textContent ?? "").includes("订单详情");
        const top = isTrigger ? position.top : 0;
        const bottom = isTrigger ? position.bottom : 0;
        return {
          top, bottom, left: 0, right: 0, width: 0,
          height: bottom - top, x: 0, y: top, toJSON: () => ({}),
        } as DOMRect;
      });
  }
  function setViewportHeight(height: number) {
    Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
  }

  test("opens downward with room below and upward near the screen bottom, chevron flipped", () => {
    const position = { top: 100, bottom: 146 };
    const rectSpy = mockTriggerRect(position);
    setViewportHeight(800);
    try {
      render(<recharge.PortalRechargeDialog locale="zh" model={model(order())} />);
      const trigger = screen.getByRole("button", { name: "订单详情" });
      fireEvent.click(trigger);
      let panel = document.getElementById("portal-recharge-order-details");
      expect(panel).toHaveAttribute("data-placement", "bottom");
      expect(panel?.parentElement).toHaveAttribute("data-placement", "bottom");
      expect(trigger.querySelector("svg"))
        .toHaveClass("portal-recharge-checkout__chevron--open");
      fireEvent.click(trigger);
      // Same dialog, trigger now hard against the bottom edge.
      position.top = 700;
      position.bottom = 746;
      fireEvent.click(trigger);
      panel = document.getElementById("portal-recharge-order-details");
      expect(panel).toHaveAttribute("data-placement", "top");
      expect(panel?.parentElement).toHaveAttribute("data-placement", "top");
      expect(trigger.querySelector("svg"))
        .toHaveClass("portal-recharge-checkout__chevron--open-top");
      // Height stays capped so the panel never leaves the screen.
      expect(panel?.style.maxHeight).toBe("380px");
    } finally {
      rectSpy.mockRestore();
      setViewportHeight(768);
    }
  });

  test("recomputes placement on resize while open instead of staying clipped", () => {
    const position = { top: 100, bottom: 146 };
    const rectSpy = mockTriggerRect(position);
    setViewportHeight(800);
    try {
      render(<recharge.PortalRechargeDialog locale="zh" model={model(order())} />);
      fireEvent.click(screen.getByRole("button", { name: "订单详情" }));
      expect(document.getElementById("portal-recharge-order-details"))
        .toHaveAttribute("data-placement", "bottom");
      position.top = 700;
      position.bottom = 746;
      fireEvent(window, new Event("resize"));
      expect(document.getElementById("portal-recharge-order-details"))
        .toHaveAttribute("data-placement", "top");
    } finally {
      rectSpy.mockRestore();
      setViewportHeight(768);
    }
  });
});
