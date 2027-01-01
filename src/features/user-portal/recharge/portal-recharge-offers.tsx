import { Check, LoaderCircle } from "lucide-react";

import {
  formatPortalRechargeAmount,
  formatPortalRechargeCheckoutAmount,
  portalRechargeEffectivePaymentMethods,
  portalRechargePaymentMethodIconAsset,
  portalRechargePaymentMethodLabel,
  resolvePortalRechargePaymentMethod
} from "./portal-recharge-presentation";
import type { PortalRechargeOffer, PortalRechargePaymentMethod } from "./portal-recharge-client";
import type { PortalRechargeModel, PortalRechargeOffersState } from "./use-portal-recharge";
import { portalAssetPath } from "../portal-entry";

/*
 * Alipay/WeChat switch (2026-12-16): rendered only when the server
 * offers more than one method, in the offers' canonical order.
 * Selection lives in the recharge model so the wallet section and
 * the dialog share it; creating an order resolves it against the
 * chosen offer (default Alipay).
 */
export function PortalRechargePaymentMethodSwitch({ locale, methods, model, disabledMethods = [] }: {
  locale: "zh" | "en";
  methods: readonly PortalRechargePaymentMethod[];
  model: PortalRechargeModel;
  /*
   * Wallet six-tier + bottom-settlement layout (Yi 2026-12-25): the
   * channel choice stays visible for every tier. A method the
   * selected tier cannot use (WeChat outside CNY 30 / 50) renders
   * greyed and disabled instead of vanishing, so the rule is seen
   * before picking a tier, not discovered after.
   */
  disabledMethods?: readonly PortalRechargePaymentMethod[];
}) {
  const zh = locale === "zh";
  if (methods.length < 2) return null;
  const enabledMethods = methods.filter((method) => !disabledMethods.includes(method));
  const selected = resolvePortalRechargePaymentMethod(
    { paymentMethods: enabledMethods },
    model.selectedPaymentMethod,
  );
  return (
    <div
      className="portal-recharge-method-switch"
      role="radiogroup"
      aria-label={zh ? "支付方式" : "Payment method"}
    >
      {methods.map((method) => {
        const icon = portalRechargePaymentMethodIconAsset(method);
        const isDisabled = disabledMethods.includes(method);
        const isSelected = !isDisabled && method === selected;
        return (
          <button
            key={method}
            type="button"
            role="radio"
            aria-checked={isSelected}
            className={isSelected
              ? "portal-recharge-method-switch__option portal-recharge-method-switch__option--selected"
              : isDisabled
                ? "portal-recharge-method-switch__option portal-recharge-method-switch__option--unavailable"
                : "portal-recharge-method-switch__option"}
            disabled={isDisabled || model.busy || Boolean(model.unresolvedCreateOfferRef)}
            title={isDisabled && method === "wechat_pay"
              ? zh ? "微信支付仅支持30/50元，其他金额请使用支付宝。" : "WeChat Pay is available for ¥30 / ¥50 only. Use Alipay for other amounts."
              : undefined}
            onClick={() => model.selectPaymentMethod?.(method)}
          >
            {icon ? <img alt="" aria-hidden="true" src={portalAssetPath(icon)} /> : null}
            <span>{portalRechargePaymentMethodLabel(method, locale)}</span>
            {isDisabled && method === "wechat_pay" ? (
              <span className="portal-recharge-method-switch__hint">{zh ? "仅30/50元" : "¥30/¥50 only"}</span>
            ) : null}
            {isSelected ? (
              <span className="portal-recharge-method-switch__check" aria-hidden="true">
                <Check size={12} strokeWidth={3.5} />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/*
 * WeChat only pays CNY 30 / 50 (see portal-recharge-presentation).
 * Shown wherever tiers are presented — wallet select grid and the
 * recharge dialog — but only when some tier can actually pay with
 * WeChat, so an Alipay-only catalog never mentions it.
 */
function PortalRechargeWechatNote({ locale, offers }: {
  locale: "zh" | "en";
  offers: readonly PortalRechargeOffer[];
}) {
  const show = offers.some((offer) =>
    portalRechargeEffectivePaymentMethods(offer).includes("wechat_pay"));
  if (!show) return null;
  return (
    <p className="portal-recharge-wechat-note" role="note">
      {locale === "zh" ? "微信支付仅支持30/50元，其他金额请使用支付宝。"
        : "WeChat Pay is available for ¥30 / ¥50 only. Use Alipay for other amounts."}
    </p>
  );
}

export type PortalRechargeOffersProps = {
  locale: "zh" | "en";
  model: PortalRechargeModel;
  compact?: boolean;
  onChoose?: (offerRef: string) => void | Promise<void>;
  /*
   * Wallet account overview (2026-12-12): "select" renders the server
   * denominations as a radio group only — picking a tier never creates
   * an order and never names a payment provider. The wallet's single
   * capsule button owns order creation for the selected tier. The
   * default "pay" variant keeps the per-offer payment action used by
   * the recharge dialog.
   */
  variant?: "pay" | "select";
  selectedOfferRef?: string | null;
  onSelect?: (offerRef: string) => void;
};

function RechargeOffersState({ locale, state, onRetry }: {
  locale: "zh" | "en";
  state: PortalRechargeOffersState;
  onRetry: () => void;
}) {
  const zh = locale === "zh";
  if (state.status === "loading") {
    return (
      <div aria-live="polite" className="portal-recharge-state" data-state="loading" role="status">
        <LoaderCircle aria-hidden="true" className="portal-recharge-status-card__spinner" />
        <p>{zh ? "正在加载充值档位…" : "Loading recharge options…"}</p>
      </div>
    );
  }
  if (state.status === "empty") {
    return (
      <div className="portal-recharge-state" data-state="empty" role="status">
        <p>{zh ? "当前没有可用的充值档位。" : "No recharge options are currently available."}</p>
      </div>
    );
  }
  if (state.status === "unavailable" || state.status === "error") {
    const unavailable = state.status === "unavailable";
    return (
      <div aria-live={unavailable ? "polite" : "assertive"} className="portal-recharge-state"
        data-state={state.status} role={unavailable ? "status" : "alert"}>
        <p>{unavailable
          ? zh ? "Coins 充值暂不可用。" : "Coins recharge is unavailable."
          : zh ? "充值档位加载失败。" : "Recharge options could not be loaded."}</p>
        {state.retryable ? <button type="button" onClick={onRetry}>{zh ? "重试" : "Retry"}</button> : null}
      </div>
    );
  }
  return null;
}

export function PortalRechargeOffers({ locale, model, compact = false, onChoose = model.createOrder, variant = "pay", selectedOfferRef = null, onSelect }: PortalRechargeOffersProps) {
  const zh = locale === "zh";
  // An unknown creation result must be recovered with its existing
  // key, not a second denomination, so every tier stays visible but
  // disabled until the attempt is confirmed or abandoned; its
  // owner presents those explicit recovery actions.
  const unresolved = Boolean(model.unresolvedCreateOfferRef);
  if (model.offersState.status !== "ready") {
    // Wallet select variant: skeleton tiles in the target 3-column
    // geometry instead of a spinner line, so tiers land in place.
    if (variant === "select" && model.offersState.status === "loading") {
      return (
        <div
          className="portal-recharge-offers portal-recharge-offers--select portal-recharge-offers--skeleton"
          role="status"
          aria-busy="true"
          aria-label={zh ? "正在加载充值档位" : "Loading recharge options"}
        >
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <span key={index} className="portal-recharge-offer-skeleton" aria-hidden="true" />
          ))}
        </div>
      );
    }
    return <RechargeOffersState locale={locale} onRetry={model.retryOffers} state={model.offersState} />;
  }
  if (variant === "select") {
    return (
      <>
      <PortalRechargeWechatNote locale={locale} offers={model.offers} />
      <div
        className="portal-recharge-offers portal-recharge-offers--select"
        role="radiogroup"
        aria-label={zh ? "Coins 充值档位" : "Coins recharge denominations"}
      >
        {model.offers.map((offer, index) => {
          const selected = offer.offerRef === selectedOfferRef;
          const amount = formatPortalRechargeCheckoutAmount(offer);
          // Bonus badge renders only for a positive ladder value;
          // 0 (or the key absent upstream, parsed as 0) keeps the
          // card byte-identical to the pre-bonus layout.
          const bonus = offer.bonusCoinUnits;
          return (
            <button
              key={offer.offerRef}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={zh
                ? `选择 ${offer.paidCoinUnits} Coins，${amount}${bonus > 0 ? `，赠送 ${bonus} Coins` : ""}，第 ${index + 1} 个档位`
                : `Select ${offer.paidCoinUnits} Coins, ${amount}${bonus > 0 ? `, plus ${bonus} bonus Coins` : ""}, option ${index + 1}`}
              className={selected
                ? "portal-recharge-offer-option portal-recharge-offer-option--selected"
                : "portal-recharge-offer-option"}
              disabled={model.busy || unresolved}
              onClick={() => onSelect?.(offer.offerRef)}
            >
              {selected ? (
                <span className="portal-recharge-offer-option__check" aria-hidden="true">
                  <Check size={12} strokeWidth={3.5} />
                </span>
              ) : null}
              <strong>{offer.paidCoinUnits} Coins</strong>
              {bonus > 0 ? (
                <span className="portal-recharge-offer-option__bonus">
                  {zh ? `送 ${bonus} Coins` : `+ ${bonus} bonus Coins`}
                </span>
              ) : null}
              <span>{amount}</span>
            </button>
          );
        })}
      </div>
      </>
    );
  }
  const switchMethods = (["alipay", "wechat_pay", "paypal"] as const)
    .filter((method) => model.offers.some((offer) =>
      portalRechargeEffectivePaymentMethods(offer).includes(method)));
  return (
    <>
      <PortalRechargeWechatNote locale={locale} offers={model.offers} />
      <PortalRechargePaymentMethodSwitch locale={locale} methods={switchMethods} model={model} />
      <ul className="portal-recharge-offers" aria-label={zh ? "Coins 充值档位" : "Coins recharge denominations"}>
      {model.offers.map((offer, index) => {
        const amount = formatPortalRechargeAmount(offer);
        // Effective methods drop WeChat outside CNY 30 / 50, so a
        // non-30/50 tier is Alipay-only here even if a stale catalog
        // still advertises WeChat for it.
        const paymentMethods = portalRechargeEffectivePaymentMethods(offer);
        // A single-method Alipay/WeChat offer names its channel on
        // the button; multi-method offers use the switch above and
        // keep the generic action.
        const singleMethod = paymentMethods.length === 1
          && paymentMethods[0] !== "paypal"
          ? paymentMethods[0]
          : null;
        const singleIcon = singleMethod
          ? portalRechargePaymentMethodIconAsset(singleMethod)
          : null;
        const actionLabel = singleMethod === "alipay"
          ? zh ? "支付宝支付" : "Pay with Alipay"
          : singleMethod === "wechat_pay"
            ? zh ? "微信支付" : "Pay with WeChat Pay"
            : zh ? "创建订单并支付" : "Create order and pay";
        const paymentLabel = zh
          ? `${actionLabel} ${offer.paidCoinUnits} Coins${offer.bonusCoinUnits > 0 ? `，赠送 ${offer.bonusCoinUnits} Coins` : ""}，${amount}，第 ${index + 1} 个档位`
          : `${actionLabel} for ${offer.paidCoinUnits} Coins${offer.bonusCoinUnits > 0 ? `, plus ${offer.bonusCoinUnits} bonus Coins` : ""}, ${amount}, option ${index + 1}`;
        const creatingOrderLabel = zh
          ? `正在创建订单：${offer.paidCoinUnits} Coins，${amount}，第 ${index + 1} 个档位`
          : `Creating order for ${offer.paidCoinUnits} Coins, ${amount}, option ${index + 1}`;
        return (
          <li key={offer.offerRef}>
            <div className="portal-recharge-offer-details">
              {!compact ? <span className="portal-recharge-offer-label">{zh ? "到账 Coins" : "Coins to receive"}</span> : null}
              <strong>{offer.paidCoinUnits} Coins</strong>
              {offer.bonusCoinUnits > 0 ? (
                <span className="portal-recharge-offer-bonus">
                  {zh ? `送 ${offer.bonusCoinUnits} Coins` : `+ ${offer.bonusCoinUnits} bonus Coins`}
                </span>
              ) : null}
              <div className="portal-recharge-offer-amount">
                {!compact ? <span className="portal-recharge-offer-label">{zh ? "支付金额" : "Payment amount"}</span> : null}
                <span>{amount}</span>
              </div>
              {!compact || !singleMethod ? (
                <div className="portal-recharge-payment-methods" aria-label={zh ? "支付方式" : "Payment methods"}>
                  {paymentMethods.map(method => <span key={method}>{portalRechargePaymentMethodLabel(method, locale)}</span>)}
                </div>
              ) : null}
            </div>
            <button aria-busy={model.busy ? "true" : undefined}
              aria-label={model.busy ? creatingOrderLabel : paymentLabel}
              className={singleMethod ? `portal-recharge-pay-button portal-recharge-pay-button--${singleMethod}` : "portal-recharge-pay-button"}
              type="button" disabled={model.busy || unresolved} onClick={() => void onChoose(offer.offerRef)}>
              {singleIcon && !model.busy ? <img alt="" aria-hidden="true" src={portalAssetPath(singleIcon)} /> : null}
              {model.busy ? zh ? "正在创建订单…" : "Creating order…"
                : actionLabel}
            </button>
          </li>
        );
      })}
      </ul>
    </>
  );
}
