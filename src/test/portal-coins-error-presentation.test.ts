import { describe, expect, test } from "vitest";
import type {
  PortalCoinCommerceClientErrorCode,
  PortalCoinFulfillmentSafeCode,
  PortalCoinOrder
} from "../features/user-portal/commerce/api-contract";
import type { PortalCoinOrderUiState } from "../features/user-portal/commerce/use-coins-purchase-flow";
import {
  portalCoinCommerceErrorText,
  portalCoinFulfillmentFailureText,
  portalCoinOrderStatusNarrative,
  portalCoinOrderStatusText
} from "../features/user-portal/commerce/commerce-error-presentation";
import {
  formatPortalDateTime
} from "../features/user-portal/portal-commerce-presentation";

const knownErrors: Record<PortalCoinCommerceClientErrorCode, boolean> = {
  cancel_window_closed: false,
  capture_in_progress: true,
  commerce_not_found: false,
  commerce_rate_limited: true,
  commerce_request_failed: true,
  commerce_request_invalid: false,
  commerce_session_invalid: false,
  commerce_unavailable: true,
  deferred_transition_conflict: false,
  idempotency_key_required: false,
  idempotency_key_reused: false,
  insufficient_coins: false,
  offer_unavailable: false,
  plan_switch_already_scheduled: false,
  plan_switch_application_pending: false,
  plan_switch_authority_mode_unsupported: false,
  plan_switch_authority_row_present: false,
  plan_switch_commerce_model_unsupported: false,
  plan_switch_credit_exceeds_price: false,
  plan_switch_precheck_unavailable: false,
  plan_switch_state_changed: false,
  plan_switch_upgrade_window_closed: false,
  plan_switch_cycle_misaligned: false,
  quote_expired: false,
  quote_stale: false,
  reconciliation_required: false,
  wallet_first_deferred_required: false,
  wallet_not_active: false
};

describe("Coins consumer presentation whitelist", () => {
  test.each(Object.entries(knownErrors))("maps %s in both languages without raw codes or a false retry guarantee", (value, retryable) => {
    const code = value as PortalCoinCommerceClientErrorCode;
    for (const locale of ["zh", "en"] as const) {
      const message = portalCoinCommerceErrorText(code, locale);
      expect(message).toBeTruthy();
      expect(message).not.toContain(code);
      expect(message).not.toMatch(/安全重试|Retry safely|未扣款|not charged|no charge|后端|幂等|idempotency/i);
      if (!retryable) expect(message).not.toMatch(/重试|try again|retry/i);
    }
  });

  test.each(["untrusted-message", "__proto__", "constructor", "toString"])(
    "unknown or prototype code %s uses only fixed safe fallback copy",
    (value) => {
      for (const locale of ["zh", "en"] as const) {
        const message = portalCoinCommerceErrorText(value as PortalCoinCommerceClientErrorCode, locale);
        expect(message).toBe(portalCoinCommerceErrorText("commerce_request_failed", locale));
        expect(message).not.toContain(value);
        expect(portalCoinFulfillmentFailureText(value as PortalCoinFulfillmentSafeCode, locale))
          .toBe(portalCoinFulfillmentFailureText("fulfillment_result_invalid", locale));
        expect(portalCoinOrderStatusText(value as PortalCoinOrderUiState, locale, "subscription_plan"))
          .toBe(portalCoinOrderStatusText("reconciliation_required", locale, "subscription_plan"));
      }
    }
  );

  test.each([
    ["zh", "subscription_plan", "正在开通服务", "购买完成，服务已开通", "本次服务开通结果尚未确认，请联系支持"],
    ["en", "subscription_plan", "Activating your service", "Purchase complete. Your service is active.", "This service activation has not been confirmed. Contact support."],
    ["zh", "data_pack", "正在发放流量", "购买完成，流量已到账", "本次流量到账结果尚未确认，请联系支持"],
    ["en", "data_pack", "Adding your data allowance", "Purchase complete. Your data allowance has been added.", "This data allowance has not been confirmed. Contact support."]
  ] as const)("distinguishes pending, complete, and failed %s %s", (locale, kind, pending, complete, failed) => {
    expect(portalCoinOrderStatusText("delivering", locale, kind)).toBe(pending);
    expect(portalCoinOrderStatusText("succeeded", locale, kind)).toBe(complete);
    expect(portalCoinOrderStatusText("delivery_failed", locale, kind)).toBe(failed);
    for (const state of ["reserved", "settling", "cancelled", "capture_failed", "reconciliation_required"] as const) {
      expect(portalCoinOrderStatusText(state, locale, kind)).not.toMatch(/购买完成|购买成功|Purchase complete/);
    }
  });

  test.each([
    "fulfillment_attempt_limit",
    "fulfillment_handler_failed",
    "fulfillment_handler_unavailable",
    "fulfillment_result_invalid"
  ] as const)("does not infer absent side effects from %s", (code) => {
    for (const locale of ["zh", "en"] as const) {
      expect(portalCoinFulfillmentFailureText(code, locale))
        .not.toMatch(/尚未发放|无法发放|未到账|未开通|has not been fulfilled|cannot be fulfilled|has not been activated|has not been added/);
    }
  });
});

const narrativeOrder: PortalCoinOrder = {
  orderRef: "order_narrative",
  offer: {
    offerRef: "offer_basic",
    offerVersionRef: "offer_version_basic",
    category: "plan",
    title: { zh: "基础套餐", en: "Basic plan" },
    summary: { zh: "基础说明", en: "Basic summary" },
    importantNotices: { zh: [], en: [] },
    baseCoinUnits: 15,
    referencePrice: { currency: "CNY", amountMinor: 1500 },
    acceptedCoinTypes: ["paid_coins"],
    delivery: {
      kind: "subscription_plan",
      durationDays: 30,
      monthlyTrafficGb: 100,
      trafficGb: null,
      neverExpires: false,
      discountBasisPoints: 0
    }
  },
  amountUnits: 15,
  allocation: [{ coinType: "paid_coins", amountUnits: 15 }],
  paymentStatus: "held",
  cancelUntil: "2026-07-27T20:05:00.000Z",
  fulfillment: { status: "not_requested", safeCode: null },
  createdAt: "2026-07-27T19:55:00.000Z",
  updatedAt: "2026-07-27T19:55:00.000Z"
};

describe("Coins order opening narrative", () => {
  test.each(["reserved", "settling", "delivering"] as const)(
    "names the plan being opened in the %s state",
    (state) => {
      expect(portalCoinOrderStatusNarrative(narrativeOrder, state, "zh"))
        .toBe("正在为你开通 基础套餐 订阅…");
      expect(portalCoinOrderStatusNarrative(narrativeOrder, state, "en"))
        .toBe("Activating your Basic plan subscription…");
    }
  );

  test("congratulates an immediate purchase with the order's delivery time", () => {
    const delivered: PortalCoinOrder = {
      ...narrativeOrder,
      paymentStatus: "captured",
      fulfillment: { status: "delivered", safeCode: null },
      updatedAt: "2026-07-27T19:57:00.000Z"
    };
    expect(portalCoinOrderStatusNarrative(delivered, "succeeded", "zh"))
      .toBe(`恭喜你，基础套餐 订阅已开通，将于 ${formatPortalDateTime("2026-07-27T19:57:00.000Z", "zh")} 生效`);
    expect(portalCoinOrderStatusNarrative(delivered, "succeeded", "en"))
      .toBe(`Congratulations, your Basic plan subscription is ready and takes effect at ${formatPortalDateTime("2026-07-27T19:57:00.000Z", "en")}.`);
  });

  test("uses the scheduled switch effectiveAt, not the order update time", () => {
    const delivered: PortalCoinOrder = {
      ...narrativeOrder,
      paymentStatus: "captured",
      fulfillment: { status: "delivered", safeCode: null },
      updatedAt: "2026-07-27T19:57:00.000Z",
      planSwitch: {
        kind: "renewal",
        creditUnits: 0,
        chargeUnits: 15,
        effectiveAt: "2026-08-26T19:55:00.000Z",
        cancelsPendingDowngrade: false
      }
    };
    expect(portalCoinOrderStatusNarrative(delivered, "succeeded", "zh"))
      .toBe(`恭喜你，基础套餐 订阅已开通，将于 ${formatPortalDateTime("2026-08-26T19:55:00.000Z", "zh")} 生效`);
  });

  test("keeps the after-current-subscription wording for a scheduled downgrade", () => {
    const delivered: PortalCoinOrder = {
      ...narrativeOrder,
      paymentStatus: "captured",
      fulfillment: { status: "delivered", safeCode: null },
      planSwitch: {
        kind: "downgrade_scheduled",
        creditUnits: 0,
        chargeUnits: 15,
        effectiveAt: "2026-08-26T19:55:00.000Z",
        cancelsPendingDowngrade: false
      }
    };
    expect(portalCoinOrderStatusNarrative(delivered, "succeeded", "zh"))
      .toBe(`恭喜你，基础套餐 订阅已开通，将于 ${formatPortalDateTime("2026-08-26T19:55:00.000Z", "zh")} 生效（当前订阅结束后生效）`);
  });

  test("omits the time instead of inventing one when a downgrade has no effectiveAt", () => {
    const delivered: PortalCoinOrder = {
      ...narrativeOrder,
      paymentStatus: "captured",
      fulfillment: { status: "delivered", safeCode: null },
      planSwitch: {
        kind: "downgrade_scheduled",
        creditUnits: 0,
        chargeUnits: 15,
        effectiveAt: null,
        cancelsPendingDowngrade: false
      }
    };
    expect(portalCoinOrderStatusNarrative(delivered, "succeeded", "zh"))
      .toBe("恭喜你，基础套餐 订阅已开通，当前订阅结束后生效");
  });

  test("stays out of the way for data packs and non-success terminal states", () => {
    const dataPack: PortalCoinOrder = {
      ...narrativeOrder,
      offer: {
        ...narrativeOrder.offer,
        category: "data_pack",
        delivery: {
          kind: "data_pack",
          durationDays: null,
          monthlyTrafficGb: null,
          trafficGb: 100,
          neverExpires: true,
          discountBasisPoints: null
        }
      }
    };
    expect(portalCoinOrderStatusNarrative(dataPack, "reserved", "zh")).toBeNull();
    expect(portalCoinOrderStatusNarrative(dataPack, "succeeded", "zh")).toBeNull();
    for (const state of ["cancelled", "capture_failed", "delivery_failed", "reconciliation_required"] as const) {
      expect(portalCoinOrderStatusNarrative(narrativeOrder, state, "zh")).toBeNull();
    }
  });
});
