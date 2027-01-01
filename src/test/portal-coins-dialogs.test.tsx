import { createElement } from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  CoinsPurchaseDialog,
  ProductDetailDialog,
  type PortalCoinOffer,
  type PortalCoinOrder,
  type PortalCoinQuote
} from "../features/user-portal/commerce";
import {
  CoinsPaymentStatusCard
} from "../features/user-portal/commerce/components/coins-payment-status-card";
import {
  formatPortalDateTime
} from "../features/user-portal/portal-commerce-presentation";
import type {
  PortalCoinOrderUiState
} from "../features/user-portal/commerce/use-coins-purchase-flow";

const offer: PortalCoinOffer = {
  offerRef: "offer_basic",
  offerVersionRef: "offer_version_basic",
  category: "plan",
  title: { zh: "基础套餐", en: "Basic plan" },
  summary: { zh: "基础说明", en: "Basic summary" },
  importantNotices: {
    zh: ["购买后按订单状态交付"],
    en: ["Delivery follows the Order state"]
  },
  baseCoinUnits: 15,
  referencePrice: { currency: "CNY", amountMinor: 1500 },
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

const insufficientQuote: PortalCoinQuote = {
  quoteRef: "quote_basic",
  offer,
  amountUnits: 15,
  appliedDiscountBasisPoints: 0,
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
  },
  expiresAt: "2026-07-27T20:00:00.000Z"
};

const heldOrder: PortalCoinOrder = {
  orderRef: "order_basic",
  offer,
  amountUnits: 15,
  allocation: [{ coinType: "paid_coins", amountUnits: 15 }],
  paymentStatus: "held",
  cancelUntil: "2026-07-27T20:05:00.000Z",
  fulfillment: { status: "not_requested", safeCode: null },
  createdAt: "2026-07-27T19:55:00.000Z",
  updatedAt: "2026-07-27T19:55:00.000Z"
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Portal Coins dialogs", () => {
  test("removes the unfinished-order explanation when the resumed order completes", () => {
    const props = {
      locale: "en" as const,
      quote: null,
      order: heldOrder,
      submitting: false,
      cancelling: false,
      resumingExistingOrder: true,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onRefresh: vi.fn(),
      onRequestClose: vi.fn()
    };
    const view = render(createElement(CoinsPurchaseDialog, props));
    expect(screen.getByRole("status")).toHaveTextContent("You have an unfinished order.");
    view.rerender(createElement(CoinsPurchaseDialog, {
      ...props,
      order: {
        ...heldOrder,
        paymentStatus: "captured",
        fulfillment: { status: "delivered", safeCode: null }
      }
    }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText(
      `Congratulations, your Basic plan subscription is ready and takes effect at ${formatPortalDateTime(heldOrder.updatedAt, "en")}.`
    )).toBeInTheDocument();
  });

  test.each([
    ["zh", "取消期限已结束，无法再取消此订单，请刷新订单查看进度。"],
    ["en", "This order can no longer be cancelled. Refresh it to check its progress."]
  ] as const)("explains a closed cancellation window in %s without claiming a refresh failure", (locale, message) => {
    render(createElement(CoinsPaymentStatusCard, {
      locale,
      order: heldOrder,
      cancelling: false,
      errorCode: "cancel_window_closed",
      onCancel: vi.fn(),
      onRefresh: vi.fn()
    }));
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("alert")).not.toHaveTextContent(/安全重试|Retry safely|无法刷新|Unable to refresh/);
  });

  test.each([
    "fulfillment_attempt_limit",
    "fulfillment_handler_failed",
    "fulfillment_handler_unavailable",
    "fulfillment_result_invalid"
  ] as const)("presents %s as an incomplete service, not an internal handler failure or success", (safeCode) => {
    render(createElement(CoinsPaymentStatusCard, {
      locale: "zh",
      order: {
        ...heldOrder,
        paymentStatus: "captured",
        fulfillment: { status: "failed", safeCode }
      },
      cancelling: false,
      errorCode: null,
      onCancel: vi.fn(),
      onRefresh: vi.fn()
    }));
    const card = screen.getByRole("region", { name: "Coins 订单状态" });
    expect(card).toHaveTextContent("本次服务开通结果尚未确认，请联系支持");
    expect(card).not.toHaveTextContent(/服务暂未开通|尚未发放|无法发放|交付|处理失败|结果无效|次数已达|handler|fulfillment_|购买完成|购买成功/);
  });

  test("product detail is a labelled focus-contained modal with caller-owned close restoration", () => {
    const onPreview = vi.fn();
    const onRequestClose = vi.fn();
    const onRestoreFocus = vi.fn();
    const view = render(createElement(ProductDetailDialog, {
      locale: "en",
      offer,
      onPreview,
      onRequestClose,
      onRestoreFocus
    }));

    const dialog = screen.getByRole("dialog", { name: "Basic plan" });
    const title = within(dialog).getByRole("heading", {
      name: "Basic plan"
    });
    expect(title).toHaveFocus();
    expect(within(dialog).getByText("Basic summary")).toBeInTheDocument();
    expect(within(dialog).getByText(/30 days/)).toBeInTheDocument();
    expect(within(dialog).getByText(/100 GB/)).toBeInTheDocument();
    expect(within(dialog).getByText("Purchased Coins, Reward Coins"))
      .toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(
      /paid_coins|bonus_coins|reward_coins|held_coins/
    );

    const buttons = within(dialog).getAllByRole("button");
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(buttons.at(-1)).toHaveFocus();
    buttons.at(-1)?.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(buttons[0]).toHaveFocus();
    buttons[0].focus();
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(buttons.at(-1)).toHaveFocus();

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onRequestClose).toHaveBeenCalledTimes(1);
    expect(onPreview).not.toHaveBeenCalled();
    view.unmount();
    expect(onRestoreFocus).toHaveBeenCalledTimes(1);
  });

  test("Escape is consumed at the modal boundary and follows the visible Close action", () => {
    const ancestorKeyDown = vi.fn();
    const onRequestClose = vi.fn();
    const product = render(createElement(
      "div",
      { onKeyDown: ancestorKeyDown },
      createElement(ProductDetailDialog, {
        locale: "en",
        offer,
        onPreview: vi.fn(),
        onRequestClose
      })
    ));
    const productDialog = screen.getByRole("dialog", { name: "Basic plan" });
    expect(fireEvent.keyDown(productDialog, { key: "Escape" })).toBe(false);
    expect(onRequestClose).toHaveBeenCalledTimes(1);
    expect(ancestorKeyDown).not.toHaveBeenCalled();
    product.unmount();

    const lockedAncestorKeyDown = vi.fn();
    const orderClose = vi.fn();
    const onCancel = vi.fn();
    render(createElement(
      "div",
      { onKeyDown: lockedAncestorKeyDown },
      createElement(CoinsPurchaseDialog, {
        locale: "en",
        quote: insufficientQuote,
        order: heldOrder,
        submitting: false,
        cancelling: false,
        errorCode: null,
        onConfirm: vi.fn(),
        onCancel,
        onRefresh: vi.fn(),
        onRequestClose: orderClose
      })
    ));
    const orderDialog = screen.getByRole("dialog", {
      name: "Confirm Coins purchase"
    });
    expect(within(orderDialog).getByRole("button", { name: "Close" }))
      .toBeEnabled();
    expect(fireEvent.keyDown(orderDialog, { key: "Escape" })).toBe(false);
    expect(orderClose).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    expect(lockedAncestorKeyDown).not.toHaveBeenCalled();
  });

  test("insufficient confirmation shows server facts, disables confirm, and offers a recharge path", () => {
    const onConfirm = vi.fn();
    const onRequestClose = vi.fn();
    const onOpenRecharge = vi.fn();
    render(createElement(CoinsPurchaseDialog, {
      locale: "en",
      quote: insufficientQuote,
      order: null,
      submitting: false,
      cancelling: false,
      errorCode: null,
      onConfirm,
      onCancel: vi.fn(),
      onOpenRecharge,
      onRefresh: vi.fn(),
      onRequestClose
    }));

    const dialog = screen.getByRole("dialog", {
      name: "Confirm Coins purchase"
    });
    expect(within(dialog).getByText("Basic plan")).toBeInTheDocument();
    expect(within(dialog).getByText("Amount due").parentElement)
      .toHaveTextContent("Amount due15 Coins");
    expect(within(dialog).getByText("Current balance").parentElement)
      .toHaveTextContent("Current balance10 Coins");
    // The folded payment details are gone entirely: no allocation row, no
    // folded before/after balance rows, no availability row, no quote-expiry
    // time element, and no per-type balance labels anywhere in the dialog.
    expect(within(dialog).queryByText("Allocation")).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Before: 10/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/After: 10/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Availability")).not.toBeInTheDocument();
    expect(dialog.querySelector("time")).toBeNull();
    expect(dialog.querySelectorAll("details")).toHaveLength(0);
    expect(dialog).not.toHaveTextContent("Purchased Coins");
    expect(dialog).not.toHaveTextContent("Bonus Coins");
    expect(dialog).not.toHaveTextContent("Reward Coins");
    expect(dialog).not.toHaveTextContent("Held Coins");
    expect(dialog).not.toHaveTextContent(
      /paid_coins|bonus_coins|reward_coins|held_coins/
    );
    expect(within(dialog).getByText("Top-up needed").parentElement)
      .toHaveTextContent("Top-up needed5 Coins");
    expect(within(dialog).getByText("Quote valid")).toBeInTheDocument();

    const confirm = within(dialog).getByRole("button", {
      name: "Confirm payment of 15 Coins"
    });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
    const recharge = within(dialog).getByRole("button", {
      name: "Top up and pay →"
    });
    expect(recharge).toBeEnabled();
    fireEvent.click(recharge);
    expect(onOpenRecharge).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onRequestClose).toHaveBeenCalledTimes(1);
  });

  test("insufficient confirmation without a recharge handler shows no recharge entry", () => {
    render(createElement(CoinsPurchaseDialog, {
      locale: "en",
      quote: insufficientQuote,
      order: null,
      submitting: false,
      cancelling: false,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onRefresh: vi.fn(),
      onRequestClose: vi.fn()
    }));
    const dialog = screen.getByRole("dialog", {
      name: "Confirm Coins purchase"
    });
    expect(within(dialog).queryByRole("button", {
      name: "Top up and pay →"
    })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", {
      name: "Confirm payment of 15 Coins"
    })).toBeDisabled();
  });

  test.each([
    [
      "zh",
      "请确认商品和购买金额。",
      "升级立即生效，不退款；降级在当前周期结束后生效，已支付不退款；续费或升级会取消待生效的降级。"
    ],
    [
      "en",
      "Review the product and purchase amount.",
      "An upgrade takes effect immediately and is not refunded. A downgrade takes effect after the current period and the amount already paid is not refunded. Renewing or upgrading cancels a pending downgrade."
    ]
  ] as const)("a plan-switch quote keeps the review line in %s and carries no folded switch rules or price split", (locale, review, rules) => {
    const quote: PortalCoinQuote = {
      ...insufficientQuote,
      purchaseAvailability: "available",
      shortfallUnits: 0,
      amountUnits: 10,
      allocation: [{ coinType: "paid_coins", amountUnits: 10 }],
      balances: {
        before: { ...insufficientQuote.balances.before, paidCoins: 100 },
        after: {
          ...insufficientQuote.balances.after,
          paidCoins: 90,
          heldCoins: 10
        }
      },
      planSwitch: {
        kind: "upgrade_inplace",
        creditUnits: 5,
        chargeUnits: 10,
        effectiveAt: null,
        cancelsPendingDowngrade: false
      }
    };
    render(createElement(CoinsPurchaseDialog, {
      locale,
      quote,
      order: null,
      submitting: false,
      cancelling: false,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onRefresh: vi.fn(),
      onRequestClose: vi.fn()
    }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(review);
    // The folded service notes and payment details are gone entirely: no
    // switch rules text and no list-price / switch-credit split. Only the
    // server-projected amount due stays visible.
    expect(dialog).not.toHaveTextContent(rules);
    expect(dialog).toHaveAttribute("aria-labelledby");
    expect(screen.getByRole("dialog", {
      name: locale === "zh" ? "套餐升级" : "Upgrade plan"
    })).toBeInTheDocument();
    const listPrice = locale === "zh" ? "套餐标价" : "List price";
    const credit = locale === "zh" ? "已付切换费用抵扣" : "Paid switch credit";
    const due = locale === "zh" ? "本次支付" : "Amount due";
    expect(within(dialog).queryByText(listPrice)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(credit)).not.toBeInTheDocument();
    expect(within(dialog).getByText(due).parentElement)
      .toHaveTextContent(`${due}10 Coins`);
  });

  test("a quote without a plan switch omits the switch rules", () => {
    render(createElement(CoinsPurchaseDialog, {
      locale: "en",
      quote: {
        ...insufficientQuote,
        purchaseAvailability: "available",
        shortfallUnits: 0,
        allocation: [{ coinType: "paid_coins", amountUnits: 15 }],
        balances: {
          before: { ...insufficientQuote.balances.before, paidCoins: 20 },
          after: {
            ...insufficientQuote.balances.after,
            paidCoins: 5,
            heldCoins: 15
          }
        }
      },
      order: null,
      submitting: false,
      cancelling: false,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onRefresh: vi.fn(),
      onRequestClose: vi.fn()
    }));
    expect(screen.getByRole("dialog")).not.toHaveTextContent(
      "An upgrade takes effect immediately"
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Review the product and purchase amount."
    );
    // Without a plan switch there is no list-price/credit split to show.
    expect(screen.getByRole("dialog")).not.toHaveTextContent("List price");
    expect(screen.getByRole("dialog")).not.toHaveTextContent("Paid switch credit");
    expect(screen.getByRole("dialog", {
      name: "Confirm Coins purchase"
    })).toBeInTheDocument();
  });

  test("submitting Order marks the dialog busy and locks Close and Escape", () => {
    const onRequestClose = vi.fn();
    render(createElement(CoinsPurchaseDialog, {
      locale: "en",
      quote: {
        ...insufficientQuote,
        purchaseAvailability: "available",
        shortfallUnits: 0,
        allocation: [{ coinType: "paid_coins", amountUnits: 15 }],
        balances: {
          before: { ...insufficientQuote.balances.before, paidCoins: 20 },
          after: {
            ...insufficientQuote.balances.after,
            paidCoins: 5,
            heldCoins: 15
          }
        }
      },
      order: null,
      submitting: true,
      cancelling: false,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onRefresh: vi.fn(),
      onRequestClose
    }));

    const dialog = screen.getByRole("dialog", {
      name: "Confirm Coins purchase"
    });
    expect(dialog).toHaveAttribute("aria-busy", "true");
    expect(within(dialog).getByRole("button", {
      name: "Close"
    })).toBeDisabled();
    expect(fireEvent.keyDown(dialog, { key: "Escape" })).toBe(false);
    expect(onRequestClose).not.toHaveBeenCalled();
  });

  test("cancelling marks the dialog busy, announces progress, and locks duplicate actions", () => {
    const onCancel = vi.fn();
    const onRefresh = vi.fn();
    const onRequestClose = vi.fn();
    render(createElement(CoinsPurchaseDialog, {
      locale: "en",
      quote: insufficientQuote,
      order: heldOrder,
      submitting: false,
      cancelling: true,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel,
      onRefresh,
      onRequestClose
    }));

    const dialog = screen.getByRole("dialog", {
      name: "Confirm Coins purchase"
    });
    expect(dialog).toHaveAttribute("aria-busy", "true");
    expect(within(dialog).getByText("Cancelling the Order…"))
      .toHaveAttribute("aria-live", "polite");
    expect(within(dialog).queryByRole("button", { name: "Cancel Order" }))
      .toBeNull();
    expect(within(dialog).getByRole("button", { name: "Refresh Order" }))
      .toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Close" }))
      .toBeDisabled();
    expect(fireEvent.keyDown(dialog, { key: "Escape" })).toBe(false);
    expect(onCancel).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(onRequestClose).not.toHaveBeenCalled();
  });

  test.each([
    ["en", "Allocation", /Before: 10/, /After: 10/],
    ["zh", "分配", /之前: 10/, /之后: 10/]
  ] as const)(
    "server-valid insufficient Quote renders no allocation breakdown in %s",
    (locale, allocationLabel, beforeText, afterText) => {
      const validInsufficientQuote: PortalCoinQuote = {
        ...insufficientQuote,
        allocation: [],
        balances: {
          before: { ...insufficientQuote.balances.before },
          after: { ...insufficientQuote.balances.before }
        }
      };
      render(createElement(CoinsPurchaseDialog, {
        locale,
        quote: validInsufficientQuote,
        order: null,
        submitting: false,
        cancelling: false,
        errorCode: null,
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
        onRefresh: vi.fn(),
        onRequestClose: vi.fn()
      }));

      const dialog = screen.getByRole("dialog");
      // No allocation row and no folded before/after balance rows remain,
      // even when the server sends a valid empty allocation.
      expect(within(dialog).queryByText(allocationLabel))
        .not.toBeInTheDocument();
      expect(within(dialog).queryByText(beforeText)).not.toBeInTheDocument();
      expect(within(dialog).queryByText(afterText)).not.toBeInTheDocument();
      expect(within(dialog).getByText(
        locale === "zh" ? "还需充值" : "Top-up needed"
      ).parentElement).toHaveTextContent("5 Coins");
    }
  );

  test("order refresh or cancel rejection is announced as a safe alert", () => {
    render(createElement(CoinsPurchaseDialog, {
      locale: "en",
      quote: insufficientQuote,
      order: heldOrder,
      submitting: false,
      cancelling: false,
      errorCode: "commerce_unavailable",
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onRefresh: vi.fn(),
      onRequestClose: vi.fn()
    }));

    const dialog = screen.getByRole("dialog", {
      name: "Confirm Coins purchase"
    });
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "The Marketplace is temporarily unavailable. Try again later."
    );
  });

  test("held status is polite, reduced-motion safe, cancellable, and Escape only closes", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({
      matches: true,
      media: "(prefers-reduced-motion: reduce)",
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    })));
    const onCancel = vi.fn();
    const onRequestClose = vi.fn();
    render(createElement(CoinsPurchaseDialog, {
      locale: "en",
      quote: insufficientQuote,
      order: heldOrder,
      submitting: false,
      cancelling: false,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel,
      onRefresh: vi.fn(),
      onRequestClose
    }));

    const dialog = screen.getByRole("dialog", {
      name: "Confirm Coins purchase"
    });
    const status = within(dialog).getByText(
      "Activating your Basic plan subscription…"
    );
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status.parentElement).toHaveClass(
      "portal-coins-payment-status__status"
    );
    const spinner = dialog.querySelector<HTMLElement>(
      ".portal-coins-status-spinner"
    );
    expect(spinner).toHaveAttribute("aria-hidden", "true");
    expect(spinner).toHaveAttribute("data-motion", "reduced");
    expect(spinner?.tagName).toBe("svg");
    expect(spinner).toHaveClass("lucide-loader-circle");
    expect(status.parentElement).toContainElement(spinner);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onRequestClose).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", {
      name: "Cancel Order"
    }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test("uses the frozen pending indicator, terminal marker, and action availability for all eight order states", () => {
    const stateCases = {
      reserved: {
        order: heldOrder,
        pending: true
      },
      settling: {
        order: { ...heldOrder, paymentStatus: "capture_pending" },
        pending: true
      },
      delivering: {
        order: {
          ...heldOrder,
          paymentStatus: "captured",
          fulfillment: { status: "pending", safeCode: null }
        },
        pending: true
      },
      succeeded: {
        order: {
          ...heldOrder,
          paymentStatus: "captured",
          fulfillment: { status: "delivered", safeCode: null }
        },
        pending: false
      },
      delivery_failed: {
        order: {
          ...heldOrder,
          paymentStatus: "captured",
          fulfillment: {
            status: "failed",
            safeCode: "fulfillment_handler_failed"
          }
        },
        pending: false
      },
      cancelled: {
        order: { ...heldOrder, paymentStatus: "cancelled" },
        pending: false
      },
      capture_failed: {
        order: { ...heldOrder, paymentStatus: "capture_failed" },
        pending: false
      },
      reconciliation_required: {
        order: {
          ...heldOrder,
          paymentStatus: "reconciliation_required"
        },
        pending: false
      }
    } satisfies Record<
      PortalCoinOrderUiState,
      { order: PortalCoinOrder; pending: boolean }
    >;

    Object.entries(stateCases).forEach(([
      expectedState,
      { order, pending }
    ]) => {
      const view = render(createElement(CoinsPaymentStatusCard, {
        cancelling: false,
        errorCode: null,
        locale: "en",
        onCancel: vi.fn(),
        onRefresh: vi.fn(),
        order
      }));
      const card = screen.getByRole("region", {
        name: "Coins Order status"
      });
      expect(card).toHaveClass(
        `portal-coins-payment-status--${expectedState}`
      );
      expect(card.querySelector(".portal-coins-payment-status__status"))
        .toBeInTheDocument();
      const spinner = card.querySelector(".portal-coins-status-spinner");
      const marker = card.querySelector(".portal-coins-status-marker");
      if (pending) {
        expect(spinner).toBeInTheDocument();
        expect(spinner).toHaveClass("lucide-loader-circle");
        expect(marker).not.toBeInTheDocument();
      } else {
        expect(spinner).not.toBeInTheDocument();
        expect(marker).toBeInTheDocument();
        expect(marker).toHaveClass("lucide-circle");
        expect(marker).toHaveAttribute("fill", "none");
      }
      const cancel = within(card).queryByRole("button", {
        name: "Cancel Order"
      });
      if (expectedState === "reserved") {
        expect(cancel).toBeInTheDocument();
        expect(cancel).toHaveClass(
          "portal-coins-payment-status__action--quiet"
        );
      } else {
        expect(cancel).not.toBeInTheDocument();
      }
      expect(within(card).getByRole("button", {
        name: "Refresh Order"
      })).toHaveClass(
        "portal-coins-payment-status__action--secondary"
      );
      view.unmount();
    });
  });

  test("quote countdown ticks every second from the server expiry and is display-only", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-07-27T19:50:00.000Z"));
      render(createElement(CoinsPurchaseDialog, {
        locale: "en",
        quote: insufficientQuote,
        order: null,
        submitting: false,
        cancelling: false,
        errorCode: null,
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
        onRefresh: vi.fn(),
        onRequestClose: vi.fn()
      }));
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getByText("Quote valid").parentElement)
        .toHaveTextContent("Quote valid10:00");
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(within(dialog).getByText("Quote valid").parentElement)
        .toHaveTextContent("Quote valid09:59");
      act(() => {
        vi.advanceTimersByTime(599 * 1000);
      });
      expect(within(dialog).getByText("Quote valid").parentElement)
        .toHaveTextContent("Quote validQuote expired");
    } finally {
      vi.useRealTimers();
    }
  });

  test("an expired countdown never gates the confirm action", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-07-27T20:00:01.000Z"));
      render(createElement(CoinsPurchaseDialog, {
        locale: "en",
        quote: {
          ...insufficientQuote,
          purchaseAvailability: "available",
          shortfallUnits: 0,
          allocation: [{ coinType: "paid_coins", amountUnits: 15 }],
          balances: {
            before: { ...insufficientQuote.balances.before, paidCoins: 20 },
            after: {
              ...insufficientQuote.balances.after,
              paidCoins: 5,
              heldCoins: 15
            }
          }
        },
        order: null,
        submitting: false,
        cancelling: false,
        errorCode: null,
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
        onRefresh: vi.fn(),
        onRequestClose: vi.fn()
      }));
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getByText("Quote valid").parentElement)
        .toHaveTextContent("Quote validQuote expired");
      // Display-only: validity stays with the server. The button is not
      // disabled by the countdown; a stale quote fails server-side with
      // quote_expired and the existing retry path re-quotes.
      expect(within(dialog).getByRole("button", {
        name: "Confirm payment of 15 Coins"
      })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  test("a renewal quote is titled as a renewal and shows no server price split", () => {
    render(createElement(CoinsPurchaseDialog, {
      locale: "zh",
      quote: {
        ...insufficientQuote,
        purchaseAvailability: "available",
        shortfallUnits: 0,
        amountUnits: 180,
        balances: {
          before: { bonusCoins: 0, paidCoins: 70, rewardCoins: 0, heldCoins: 0 },
          after: { bonusCoins: 0, paidCoins: 70, rewardCoins: 0, heldCoins: 0 }
        },
        offer: { ...offer, baseCoinUnits: 200 },
        planSwitch: {
          kind: "renewal",
          creditUnits: 20,
          chargeUnits: 180,
          effectiveAt: null,
          cancelsPendingDowngrade: false
        }
      },
      order: null,
      submitting: false,
      cancelling: false,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onRefresh: vi.fn(),
      onRequestClose: vi.fn()
    }));
    const dialog = screen.getByRole("dialog", { name: "套餐续费" });
    // The list-price / switch-credit split lived in the removed folded
    // payment details; only the server-projected amount due stays visible.
    expect(within(dialog).queryByText("套餐标价")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("已付切换费用抵扣"))
      .not.toBeInTheDocument();
    expect(within(dialog).getByText("本次支付").parentElement)
      .toHaveTextContent("本次支付180 Coins");
    expect(within(dialog).getByText("当前余额").parentElement)
      .toHaveTextContent("当前余额70 Coins");
    expect(within(dialog).queryByText("还需充值")).not.toBeInTheDocument();
  });

  test("an open Coins dialog locks body scroll and restores it on close", () => {
    const previousOverflow = document.body.style.overflow;
    expect(previousOverflow).toBe("");
    const view = render(createElement(ProductDetailDialog, {
      locale: "en",
      offer,
      onPreview: vi.fn(),
      onRequestClose: vi.fn()
    }));
    expect(document.body.style.overflow).toBe("hidden");
    view.unmount();
    expect(document.body.style.overflow).toBe("");
  });
});

describe("checkout dialog folded disclosures removed", () => {
  test("shows no payment-details or service-notes disclosure and no Coins note line", () => {
    const quote: PortalCoinQuote = {
      ...insufficientQuote,
      purchaseAvailability: "available",
      shortfallUnits: 0,
      amountUnits: 10,
      allocation: [{ coinType: "paid_coins", amountUnits: 10 }],
      balances: {
        before: { ...insufficientQuote.balances.before, paidCoins: 100 },
        after: {
          ...insufficientQuote.balances.after,
          paidCoins: 90,
          heldCoins: 10
        }
      },
      planSwitch: {
        kind: "upgrade_inplace",
        creditUnits: 5,
        chargeUnits: 10,
        effectiveAt: null,
        cancelsPendingDowngrade: false
      }
    };
    render(createElement(CoinsPurchaseDialog, {
      locale: "zh",
      quote,
      order: null,
      submitting: false,
      cancelling: false,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onRefresh: vi.fn(),
      onRequestClose: vi.fn()
    }));
    const dialog = screen.getByRole("dialog");
    // Neither folded disclosure exists any more, and none of the raw rows
    // they carried (accepted coin types, allocation, per-type balance
    // arrows, quote expiry, purchase terms, switch rules) leaks back in.
    expect(dialog.querySelectorAll("details")).toHaveLength(0);
    expect(within(dialog).queryByText("支付明细")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("业务说明")).not.toBeInTheDocument();
    expect(dialog).not.toHaveTextContent("接受的 Coins");
    expect(dialog).not.toHaveTextContent("分配");
    expect(dialog).not.toHaveTextContent("四类余额明细");
    expect(dialog).not.toHaveTextContent("报价到期");
    expect(dialog).not.toHaveTextContent("购买后按订单状态交付");
    expect(dialog).not.toHaveTextContent("升级立即生效，不退款");
    // Nothing replaces them: the space stays empty, with no Coins note line.
    expect(within(dialog).queryByText("Coins 均可用于结算"))
      .not.toBeInTheDocument();
    expect(dialog.querySelector(".portal-coins-purchase-dialog__coins-note"))
      .toBeNull();
    // Amount rows and the countdown stay as they were.
    expect(within(dialog).getByText("本次支付").parentElement)
      .toHaveTextContent("本次支付10 Coins");
    expect(within(dialog).getByText("报价有效").parentElement).toBeInTheDocument();
  });
});

describe("Coins purchase confirmation rebuild", () => {
  const rebuildQuote: PortalCoinQuote = {
    ...insufficientQuote,
    purchaseAvailability: "available",
    shortfallUnits: 0,
    amountUnits: 20,
    allocation: [{ coinType: "paid_coins", amountUnits: 20 }],
    balances: {
      before: { bonusCoins: 0, paidCoins: 320, rewardCoins: 0, heldCoins: 0 },
      after: { bonusCoins: 0, paidCoins: 300, rewardCoins: 0, heldCoins: 20 }
    },
    planSwitch: {
      kind: "downgrade_scheduled",
      creditUnits: 0,
      chargeUnits: 20,
      effectiveAt: null,
      cancelsPendingDowngrade: false
    }
  };

  function renderRebuild(quote: PortalCoinQuote = rebuildQuote) {
    render(createElement(CoinsPurchaseDialog, {
      locale: "zh",
      quote,
      order: null,
      submitting: false,
      cancelling: false,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onRefresh: vi.fn(),
      onRequestClose: vi.fn()
    }));
    return screen.getByRole("dialog");
  }

  test("mounts the backdrop as a direct child of document.body", () => {
    const dialog = renderRebuild();
    const layer = Array.from(document.body.children).find((element) =>
      element.classList.contains("portal-coins-dialog-theme"));
    expect(layer).not.toBeUndefined();
    expect(layer?.getAttribute("data-portal-theme")).toBe("light");
    expect(within(layer as HTMLElement).getByRole("dialog")).toBe(dialog);
  });

  test("closes through a light x button with no text close action", () => {
    const dialog = renderRebuild();
    const close = within(dialog).getByRole("button", { name: "关闭" });
    expect(close).toHaveClass("portal-coins-dialog__close");
    expect(close).toHaveTextContent("×");
    expect(dialog).not.toHaveTextContent("关闭");
  });

  test("shows the product card, centered amount, wallet rows, and countdown pill from the quote", () => {
    const dialog = renderRebuild();
    expect(within(dialog).getByText("基础套餐")).toBeInTheDocument();
    expect(within(dialog).getByText("每月 100 GB · 30 天")).toBeInTheDocument();
    expect(within(dialog).getByText("本次支付").parentElement)
      .toHaveTextContent("本次支付20 Coins");
    expect(within(dialog).getByText("当前余额").parentElement)
      .toHaveTextContent("当前余额320 Coins");
    expect(within(dialog).getByText("本次扣除").parentElement)
      .toHaveTextContent("本次扣除20 Coins");
    expect(within(dialog).getByText("支付后余额").parentElement)
      .toHaveTextContent("支付后余额300 Coins");
    const countdown = within(dialog).getByText("报价有效").parentElement;
    expect(countdown?.querySelector(".portal-coins-purchase-dialog__countdown-pill"))
      .not.toBeNull();
    expect(within(dialog).getByText("生效说明").parentElement)
      .toHaveTextContent("购买后将在当前套餐结束后生效");
    expect(within(dialog).getByRole("button", { name: "确认支付 20 Coins" }))
      .toBeEnabled();
    // Only one review hint remains: the live line above the actions. The
    // duplicated footer hint is gone.
    expect(within(dialog).getByText("请确认商品和购买金额。")).toBeInTheDocument();
    expect(within(dialog).queryByText("确认商品和金额后再提交"))
      .not.toBeInTheDocument();
    expect(within(dialog).queryByText("Coins 均可用于结算"))
      .not.toBeInTheDocument();
  });

  test("renders no payment-details disclosure or raw balance breakdown", () => {
    const dialog = renderRebuild();
    expect(dialog.querySelector(
      "details.portal-coins-purchase-dialog__payment-details"
    )).toBeNull();
    expect(dialog.querySelectorAll("details")).toHaveLength(0);
    expect(dialog).not.toHaveTextContent("接受的 Coins");
    expect(dialog).not.toHaveTextContent("分配");
    expect(dialog).not.toHaveTextContent("320 → 300");
    expect(within(dialog).queryByRole("list", { name: "四类余额明细" }))
      .not.toBeInTheDocument();
  });

  test("omits the effective note when the quote has no plan switch", () => {
    const dialog = renderRebuild({ ...rebuildQuote, planSwitch: undefined });
    expect(within(dialog).queryByText("生效说明")).not.toBeInTheDocument();
  });
});

describe("succeeded-state Start using action", () => {
  const succeededOrder: PortalCoinOrder = {
    ...heldOrder,
    paymentStatus: "captured",
    fulfillment: { status: "delivered", safeCode: null }
  };

  test("renders the capsule primary action only in the succeeded state and navigates on click", () => {
    const onOpenOverview = vi.fn();
    render(createElement(CoinsPaymentStatusCard, {
      locale: "zh",
      order: succeededOrder,
      cancelling: false,
      errorCode: null,
      onCancel: vi.fn(),
      onOpenOverview,
      onRefresh: vi.fn()
    }));
    const start = screen.getByRole("button", { name: "开始使用" });
    expect(start).toHaveClass("portal-coins-dialog__primary");
    expect(start).toHaveClass("portal-coins-payment-status__action--primary");
    // The existing exits stay: refresh remains available next to it.
    expect(screen.getByRole("button", { name: "刷新订单" }))
      .toBeInTheDocument();
    fireEvent.click(start);
    expect(onOpenOverview).toHaveBeenCalledTimes(1);
  });

  test("uses the dialog's existing bilingual pair for the action label", () => {
    render(createElement(CoinsPaymentStatusCard, {
      locale: "en",
      order: succeededOrder,
      cancelling: false,
      errorCode: null,
      onCancel: vi.fn(),
      onOpenOverview: vi.fn(),
      onRefresh: vi.fn()
    }));
    expect(screen.getByRole("button", { name: "Start using" }))
      .toBeInTheDocument();
  });

  test.each([
    ["reserved", heldOrder],
    ["cancelled", { ...heldOrder, paymentStatus: "cancelled" }],
    ["capture_failed", { ...heldOrder, paymentStatus: "capture_failed" }],
    ["delivery_failed", {
      ...heldOrder,
      paymentStatus: "captured",
      fulfillment: {
        status: "failed",
        safeCode: "fulfillment_handler_failed"
      }
    }]
  ] as const)("shows no Start using action in the %s state", (_state, order) => {
    render(createElement(CoinsPaymentStatusCard, {
      locale: "zh",
      order: order as PortalCoinOrder,
      cancelling: false,
      errorCode: null,
      onCancel: vi.fn(),
      onOpenOverview: vi.fn(),
      onRefresh: vi.fn()
    }));
    expect(screen.queryByRole("button", { name: "开始使用" }))
      .not.toBeInTheDocument();
  });

  test("the purchase dialog closes and navigates to the overview from the succeeded action", () => {
    const onOpenOverview = vi.fn();
    const onRequestClose = vi.fn();
    render(createElement(CoinsPurchaseDialog, {
      locale: "zh",
      quote: null,
      order: succeededOrder,
      submitting: false,
      cancelling: false,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onOpenOverview,
      onRefresh: vi.fn(),
      onRequestClose
    }));
    const dialog = screen.getByRole("dialog", {
      name: "确认 Coins 购买"
    });
    fireEvent.click(within(dialog).getByRole("button", {
      name: "开始使用"
    }));
    expect(onRequestClose).toHaveBeenCalledTimes(1);
    expect(onOpenOverview).toHaveBeenCalledTimes(1);
  });

  test("the purchase dialog shows no Start using action before the order succeeds", () => {
    render(createElement(CoinsPurchaseDialog, {
      locale: "zh",
      quote: null,
      order: heldOrder,
      submitting: false,
      cancelling: false,
      errorCode: null,
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
      onOpenOverview: vi.fn(),
      onRefresh: vi.fn(),
      onRequestClose: vi.fn()
    }));
    const dialog = screen.getByRole("dialog", {
      name: "确认 Coins 购买"
    });
    expect(within(dialog).queryByRole("button", { name: "开始使用" }))
      .not.toBeInTheDocument();
  });
});
