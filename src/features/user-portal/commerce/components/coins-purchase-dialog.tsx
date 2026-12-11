import { useEffect, useRef } from "react";
import type {
  PortalCoinCommerceClientErrorCode,
  PortalCoinCommerceClient,
  PortalCoinOrder,
  PortalCoinQuote,
  PortalPlanSwitchQuote
} from "../api-contract";
import {
  formatPortalDateTime,
  portalCoinTypeLabel,
  portalCoinTypeListLabel
} from "../../portal-commerce-presentation";
import {
  CoinsDialogFrame
} from "./product-detail-dialog";
import { CoinsPaymentStatusCard } from "./coins-payment-status-card";
import { formatQuoteCountdown, useQuoteCountdown } from "./quote-countdown";
import { portalCoinCommerceErrorText } from "../commerce-error-presentation";
import { isPortalCoinOrderTerminal } from "../use-coins-purchase-flow";
import { PortalDataPackSubscription } from "./portal-data-pack-subscription";

type CommerceLocale = "zh" | "en";

export type CoinsPurchaseDialogProps = {
  dataPackDelivery?: {
    commerceClient: PortalCoinCommerceClient;
    sessionRef: string;
    sessionGeneration: number;
    theme?: "light" | "dark";
    onSessionInvalid: () => void;
  };
  cancelling: boolean;
  confirmDisabled?: boolean;
  errorCode: PortalCoinCommerceClientErrorCode | null;
  locale: CommerceLocale;
  onCancel: () => void;
  onConfirm: () => void;
  onOpenRecharge?: () => void;
  onRefresh: () => void;
  onRequestClose: () => void;
  onRestoreFocus?: () => void;
  order: PortalCoinOrder | null;
  quote: PortalCoinQuote | null;
  resumingExistingOrder?: boolean;
  submitting: boolean;
  /** Portal theme layer. Defaults to "light" in the frame. */
  theme?: "light" | "dark";
};

function localized(
  locale: CommerceLocale,
  zh: string,
  en: string
) {
  return locale === "zh" ? zh : en;
}

function deliveryText(quote: PortalCoinQuote, locale: CommerceLocale) {
  const delivery = quote.offer.delivery;
  if (delivery.kind === "subscription_plan") {
    return localized(
      locale,
      `每月 ${delivery.monthlyTrafficGb} GB · ${delivery.durationDays} 天`,
      `${delivery.monthlyTrafficGb} GB monthly · ${delivery.durationDays} days`
    );
  }
  return localized(
    locale,
    `${delivery.trafficGb} GB · 永不过期`,
    `${delivery.trafficGb} GB · never expires`
  );
}

function balanceTotal(balance: PortalCoinQuote["balances"]["before"]) {
  return balance.bonusCoins + balance.paidCoins + balance.rewardCoins;
}

// Short effective note for the wallet row. It only renders when the server
// quote carries a plan switch, and the wording follows the switch kind —
// never a fixed example value.
function effectiveText(
  planSwitch: PortalPlanSwitchQuote | undefined,
  locale: CommerceLocale
): string | null {
  if (!planSwitch) return null;
  switch (planSwitch.kind) {
    case "downgrade_scheduled":
      return localized(
        locale,
        "购买后将在当前套餐结束后生效",
        "Takes effect after the current plan period ends"
      );
    case "renewal":
      return localized(
        locale,
        "续费后立即生效",
        "Takes effect immediately after renewal"
      );
    case "upgrade_inplace":
    case "upgrade_restart":
      return localized(
        locale,
        "升级立即生效",
        "Upgrade takes effect immediately"
      );
  }
}

function QuoteFacts({
  locale,
  quote
}: {
  locale: CommerceLocale;
  quote: PortalCoinQuote;
}) {
  const before = quote.balances.before;
  const after = quote.balances.after;
  const notices = quote.offer.importantNotices[locale];
  const countdown = useQuoteCountdown(quote.expiresAt);
  const planSwitch = quote.planSwitch;
  const effective = effectiveText(planSwitch, locale);
  return (
    <>
      <div className="portal-coins-purchase-dialog__product-card">
        <span aria-hidden="true" className="portal-coins-purchase-dialog__product-icon">
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3 21 8l-9 5-9-5 9-5Z" />
            <path d="m3 12 9 5 9-5" />
            <path d="m3 16 9 5 9-5" />
          </svg>
        </span>
        <div className="portal-coins-purchase-dialog__product-meta">
          <h3>{locale === "zh" ? quote.offer.title.zh : quote.offer.title.en}</h3>
          <p>{deliveryText(quote, locale)}</p>
        </div>
      </div>
      <div className="portal-coins-purchase-dialog__amount">
        <span className="portal-coins-purchase-dialog__amount-label">
          {localized(locale, "本次支付", "Amount due")}
        </span>
        <span className="portal-coins-purchase-dialog__amount-value">
          {quote.amountUnits} <span>Coins</span>
        </span>
      </div>
      <dl className="portal-coins-purchase-dialog__wallet">
        <div>
          <dt>{localized(locale, "当前余额", "Current balance")}</dt>
          <dd>{balanceTotal(before)} Coins</dd>
        </div>
        <div>
          <dt>{localized(locale, "本次扣除", "Amount deducted")}</dt>
          <dd>{quote.amountUnits} Coins</dd>
        </div>
        <div className="portal-coins-purchase-dialog__wallet-after">
          <dt>{localized(locale, "支付后余额", "Balance after payment")}</dt>
          <dd>{balanceTotal(after)} Coins</dd>
        </div>
        {quote.shortfallUnits > 0 ? (
          <div className="portal-coins-purchase-dialog__shortfall">
            <dt>{localized(locale, "还需充值", "Top-up needed")}</dt>
            <dd>{quote.shortfallUnits} Coins</dd>
          </div>
        ) : null}
        <div>
          <dt>{localized(locale, "报价有效", "Quote valid")}</dt>
          <dd>
            <span className="portal-coins-purchase-dialog__countdown-pill">
              {countdown.expired
                ? localized(locale, "报价已过期", "Quote expired")
                : formatQuoteCountdown(countdown.remainingMs)}
            </span>
          </dd>
        </div>
        {effective ? (
          <div>
            <dt>{localized(locale, "生效说明", "Takes effect")}</dt>
            <dd>{effective}</dd>
          </div>
        ) : null}
      </dl>
      <details className="portal-coins-purchase-dialog__payment-details">
        <summary>
          {localized(locale, "支付明细", "Payment details")}
          <span aria-hidden="true" className="portal-coins-dialog__business-notes-chevron">⌄</span>
        </summary>
        <dl>
          <div>
            <dt>{localized(locale, "接受的 Coins", "Accepted Coins")}</dt>
            <dd>{portalCoinTypeListLabel(quote.offer.acceptedCoinTypes, locale)}</dd>
          </div>
          {planSwitch ? (
            <div>
              <dt>{localized(locale, "套餐标价", "List price")}</dt>
              <dd>{quote.offer.baseCoinUnits} Coins</dd>
            </div>
          ) : null}
          {planSwitch && planSwitch.creditUnits > 0 ? (
            <div>
              <dt>{localized(locale, "已付切换费用抵扣", "Paid switch credit")}</dt>
              <dd>− {planSwitch.creditUnits} Coins</dd>
            </div>
          ) : null}
          <div>
            <dt>{localized(locale, "分配", "Allocation")}</dt>
            <dd>
              {quote.allocation.length === 0
                ? `${localized(locale, "无", "None")} · 0 Coins`
                : quote.allocation.map((item) => (
                  <span key={item.coinType}>
                    {portalCoinTypeLabel(item.coinType, locale)}: {item.amountUnits}
                  </span>
                ))}
            </dd>
          </div>
          <div>
            <dt>{localized(locale, "余额", "Balances")}</dt>
            <dd>
              <span>{localized(locale, "之前", "Before")}: {balanceTotal(before)}</span>
              {" · "}
              <span>{localized(locale, "之后", "After")}: {balanceTotal(after)}</span>
            </dd>
          </div>
          <div>
            <dt>{localized(locale, "报价到期", "Quote expiry")}</dt>
            <dd>
              <time dateTime={quote.expiresAt}>
                {formatPortalDateTime(quote.expiresAt, locale)}
              </time>
            </dd>
          </div>
          <div>
            <dt>{localized(locale, "可购买状态", "Availability")}</dt>
            <dd>
              {quote.purchaseAvailability === "available"
                ? localized(locale, "可购买", "Available")
                : localized(locale, "余额不足", "Insufficient balance")}
            </dd>
          </div>
        </dl>
        <ul aria-label={localized(locale, "四类余额明细", "Balance details")}>
          <li>{portalCoinTypeLabel("bonus_coins", locale)}: {before.bonusCoins} → {after.bonusCoins}</li>
          <li>{portalCoinTypeLabel("paid_coins", locale)}: {before.paidCoins} → {after.paidCoins}</li>
          <li>{portalCoinTypeLabel("reward_coins", locale)}: {before.rewardCoins} → {after.rewardCoins}</li>
          <li>{portalCoinTypeLabel("held_coins", locale)}: {before.heldCoins} → {after.heldCoins}</li>
        </ul>
      </details>
      <details className="portal-coins-purchase-dialog__business-notes">
        <summary>
          {localized(locale, "业务说明", "Service notes")}
          <span aria-hidden="true" className="portal-coins-dialog__business-notes-chevron">⌄</span>
        </summary>
        {notices.length > 0 ? (
          <ul aria-label={localized(locale, "购买须知", "Purchase terms")}>
            {notices.map((notice, index) => <li key={`${index}:${notice}`}>{notice}</li>)}
          </ul>
        ) : null}
        {quote.planSwitch ? (
          <p>
            {localized(
              locale,
              "升级立即生效，不退款；降级在当前周期结束后生效，已支付不退款；续费或升级会取消待生效的降级。",
              "An upgrade takes effect immediately and is not refunded. A downgrade takes effect after the current period and the amount already paid is not refunded. Renewing or upgrading cancels a pending downgrade."
            )}
          </p>
        ) : null}
      </details>
    </>
  );
}

export function CoinsPurchaseDialog({
  dataPackDelivery,
  cancelling,
  confirmDisabled = false,
  errorCode,
  locale,
  onCancel,
  onConfirm,
  onOpenRecharge,
  onRefresh,
  onRequestClose,
  onRestoreFocus,
  order,
  quote,
  resumingExistingOrder = false,
  submitting,
  theme
}: CoinsPurchaseDialogProps) {
  const insufficient = quote?.purchaseAvailability === "insufficient_balance";
  const showDataPackDelivery = Boolean(dataPackDelivery && !errorCode && !submitting && !cancelling
    && order?.offer.category === "data_pack"
    && order.paymentStatus === "captured"
    && order.fulfillment.status === "delivered");
  const errorRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => {
    if (errorCode && !order) errorRef.current?.focus();
  }, [errorCode, order]);
  // The purchase dialog closes on recharge: the wallet recharge flow runs
  // in the Wallet view, and returning re-opens the product with a fresh
  // server quote. The expired quote is never reused.
  const dialogTitle = showDataPackDelivery
    ? localized(locale, "订阅交付", "Subscription delivery")
    : quote?.planSwitch?.kind === "renewal"
      ? localized(locale, "套餐续费", "Renew plan")
      : quote?.planSwitch?.kind === "downgrade_scheduled"
        ? localized(locale, "套餐降级", "Downgrade plan")
        : quote?.planSwitch
          ? localized(locale, "套餐升级", "Upgrade plan")
          : localized(locale, "确认 Coins 购买", "Confirm Coins purchase");
  const liveText = errorCode
    ? portalCoinCommerceErrorText(errorCode, locale)
    : insufficient && quote
      ? localized(
          locale,
          `Coins 余额不足，缺少 ${quote.shortfallUnits} Coins。`,
          `Insufficient balance. Shortfall: ${quote.shortfallUnits} Coins.`
        )
      : submitting
        ? localized(locale, "正在提交订单。", "Submitting the Order.")
        : localized(locale, "请确认商品和购买金额。", "Review the product and purchase amount.");

  return (
    <CoinsDialogFrame
      busy={submitting || cancelling}
      closeDisabled={submitting || cancelling}
      closeLabel={localized(locale, "关闭", "Close")}
      escapeCloseEnabled={!submitting && !cancelling}
      onRequestClose={onRequestClose}
      onRestoreFocus={onRestoreFocus}
      panelClassName="portal-coins-purchase-dialog"
      theme={theme}
      title={dialogTitle}
      footer={quote && !order ? (
        <>
          <p className="portal-coins-purchase-dialog__hint">
            <span aria-hidden="true">ⓘ</span>{" "}
            {localized(locale, "确认商品和金额后再提交", "Confirm the product and amount before submitting")}
          </p>
          <button
            className="portal-coins-dialog__primary"
            disabled={insufficient || submitting || confirmDisabled}
            type="button"
            onClick={onConfirm}
          >
            {localized(
              locale,
              `确认支付 ${quote.amountUnits} Coins`,
              `Confirm payment of ${quote.amountUnits} Coins`
            )}
          </button>
          {insufficient && onOpenRecharge ? (
            <button
              className="portal-coins-dialog__secondary"
              type="button"
              onClick={onOpenRecharge}
            >
              {localized(locale, "去充值并支付 →", "Top up and pay →")}
            </button>
          ) : null}
        </>
      ) : null}
    >
      {order && resumingExistingOrder && !isPortalCoinOrderTerminal(order) ? (
        <p role="status">
          {localized(
            locale,
            "你有一笔订单尚未完成，已打开该订单供你查看进度。",
            "You have an unfinished order. It has been opened so you can check its progress."
          )}
        </p>
      ) : null}
      {!order && errorCode ? (
        <p ref={errorRef} role="alert" tabIndex={-1}>{liveText}</p>
      ) : null}
      {order ? (showDataPackDelivery ? null : (
        <CoinsPaymentStatusCard
          cancelling={cancelling}
          errorCode={errorCode}
          locale={locale}
          onCancel={onCancel}
          onRefresh={onRefresh}
          order={order}
        />
      )) : quote ? <QuoteFacts locale={locale} quote={quote} /> : null}
      {showDataPackDelivery && dataPackDelivery && order ? (
          <PortalDataPackSubscription
            {...dataPackDelivery}
            key={`${order.orderRef}:${dataPackDelivery.sessionRef}:${dataPackDelivery.sessionGeneration}`}
            orderRef={order.orderRef}
            locale={locale}
            autoLoad
          />
        ) : null}
      {!order && !errorCode ? <p aria-live="polite">{liveText}</p> : null}
    </CoinsDialogFrame>
  );
}
