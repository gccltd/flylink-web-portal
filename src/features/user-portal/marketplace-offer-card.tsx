import {
  ArrowUpRight,
  CalendarDays,
  Check,
  Crown,
  Database,
  Gem,
  Layers,
  LoaderCircle
} from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import { MarketplaceRegionFlags } from "./marketplace-regions";
import { MarketplaceCardFeatures } from "./marketplace-bluewhite";
import type {
  PortalCoinCommerceClientErrorCode,
  PortalCoinOffer,
  PortalPlanSwitchAction
} from "./commerce/api-contract";
import { portalCoinCommerceErrorText } from "./commerce/commerce-error-presentation";
import {
  formatPortalDate,
  formatPortalDateTime,
  type PortalCommercePresentationLocale
} from "./portal-commerce-presentation";

export type MarketplacePlanAction = {
  action: PortalPlanSwitchAction;
  chargeUnits: number | null;
  currentTitle: string | null;
  currentValidUntil: string | null;
  effectiveAt: string | null;
  reasonCode: PortalCoinCommerceClientErrorCode | null;
};

export type MarketplaceOfferCardProps = {
  busy: boolean;
  dashboardAccent?: boolean;
  dashboardVariant?: 0 | 1 | 2;
  // Marketplace view only: the current-plan name + expiry is shown once
  // in the page header above the grid, so the per-card line is hidden
  // there. The dashboard card keeps it (default false).
  hideCurrentContext?: boolean;
  locale: PortalCommercePresentationLocale;
  mode: "purchase" | "reserve";
  offer: PortalCoinOffer;
  onPrimary: (event: MouseEvent<HTMLButtonElement>) => void;
  planAction?: MarketplacePlanAction;
};

function switchLabel(
  planAction: MarketplacePlanAction,
  locale: PortalCommercePresentationLocale
) {
  const zh = locale === "zh";
  if (planAction.action === "current_renew") return zh ? "续费" : "Renew";
  if (planAction.action === "upgrade") {
    const amount = planAction.chargeUnits ?? 0;
    return zh
      ? `升级，补差价 ${amount} Coins`
      : `Upgrade, pay ${amount} Coins`;
  }
  if (planAction.action === "downgrade") {
    // P2 (2026-12-11): the old label carried the full date + time
    // ("期末降级（2027年9月5日 00:04 生效）", ~273px) and the glass
    // layer's nowrap + ellipsis cut it off inside a ~233px button.
    // Date-only keeps the day the user needs on one line; the exact
    // time stays in the pending banner above the grid and in the
    // button title (see downgradeTitle below).
    const date = planAction.effectiveAt
      ? formatPortalDate(planAction.effectiveAt, locale)
      : "";
    return zh
      ? `期末降级（${date}）`
      : `Downgrade (${date})`;
  }
  return zh ? "暂不可切换" : "Plan change unavailable";
}

// Full-precision downgrade label for the button title attribute: the
// exact effective time, as shown in the pending banner.
function downgradeTitle(
  planAction: MarketplacePlanAction,
  locale: PortalCommercePresentationLocale
) {
  if (planAction.action !== "downgrade" || !planAction.effectiveAt) return undefined;
  const date = formatPortalDateTime(planAction.effectiveAt, locale);
  return locale === "zh"
    ? `期末降级（${date} 生效）`
    : `Downgrade at period end (effective ${date})`;
}

function unavailableReason(
  planAction: MarketplacePlanAction,
  locale: PortalCommercePresentationLocale
) {
  if (planAction.reasonCode) {
    return portalCoinCommerceErrorText(planAction.reasonCode, locale);
  }
  if (planAction.currentValidUntil) {
    const date = formatPortalDateTime(planAction.currentValidUntil, locale);
    return locale === "zh"
      ? `你当前的套餐有效期至 ${date}。该操作暂不支持，请在到期后切换。`
      : `Your current plan runs until ${date}. This change is not available. Switch after it ends.`;
  }
  return locale === "zh" ? "该操作暂不支持。" : "This change is not available.";
}

export function MarketplaceOfferCard({
  busy,
  dashboardAccent = false,
  dashboardVariant = 0,
  hideCurrentContext = false,
  locale,
  mode,
  offer,
  onPrimary,
  planAction
}: MarketplaceOfferCardProps) {
  const zh = locale === "zh";
  const title = zh ? offer.title.zh : offer.title.en;
  // Buying another monthly/annual card while one is active is supported:
  // the new card queues after the current plan. The plan-switch state
  // reports that as unavailable with no blocking reason code.
  const buyMore = planAction?.action === "unavailable"
    && !planAction.reasonCode
    && Boolean(planAction.currentValidUntil);
  const primaryLabel = buyMore
    ? (zh ? "继续购买" : "Buy another")
    : planAction
      ? switchLabel(planAction, locale)
      : mode === "reserve"
        ? (zh ? "使用 Coins 预约" : "Reserve with Coins")
        : (zh ? "使用 Coins 购买" : "Buy with Coins");
  const currentText = hideCurrentContext
    ? null
    : planAction?.currentTitle && planAction.currentValidUntil
      ? (zh
        ? `当前套餐：${planAction.currentTitle}，有效期至 ${formatPortalDateTime(planAction.currentValidUntil, locale)}`
        : `Current plan: ${planAction.currentTitle}, expires ${formatPortalDateTime(planAction.currentValidUntil, locale)}`)
      : null;
  const unavailableReasonText = buyMore
    ? (zh
      ? "新卡将在当前套餐到期后排队生效，可叠加购买。"
      : "The new card queues after your current plan ends. Stacking is supported.")
    : planAction?.action === "unavailable"
      ? unavailableReason(planAction, locale)
      : null;
  const badgeText = planAction?.action === "current_renew"
    ? (zh ? "当前套餐" : "Current plan")
    : buyMore
      ? (zh ? "可叠加购买" : "Stackable")
      : null;
  const isCurrent = planAction?.action === "current_renew";
  // The info box carries the rule that governs a further purchase while a
  // plan is active: another plan queues after the current plan ends and
  // stacking is supported. That wording comes from the server plan-switch
  // state (an unavailable switch with no blocking reason code is exactly
  // the queue case); when no current plan exists the box shows the server
  // summary instead, and a blocked switch keeps its server reason.
  // The stacking/queue rule lives in the subscription-notice bar
  // under the grid. The card keeps the server summary verbatim; a
  // blocked-switch reason takes its place.
  const infoText = buyMore
    ? offer.summary[locale]
    : unavailableReasonText ?? offer.summary[locale];
  const delivery = offer.delivery;
  // Per-card click feedback: only the clicked card shows the spinner
  // while the purchase flow loads; it clears when the flow settles.
  const [clicked, setClicked] = useState(false);
  useEffect(() => {
    if (!busy) setClicked(false);
  }, [busy]);
  const showLoading = clicked && busy;

  return (
    <li
      className={
        planAction?.action === "current_renew"
          ? "portal-marketplace-card portal-marketplace-card--current"
          : "portal-marketplace-card"
      }
    >
      <article className={dashboardAccent
        ? `portal-marketplace-card__dashboard-layout portal-marketplace-card__concept-${dashboardVariant}`
        : undefined}>
        {badgeText ? (
          <span className="portal-marketplace-card__badge">
            {isCurrent ? <Crown aria-hidden="true" /> : null}
            {badgeText}
          </span>
        ) : null}
        {dashboardAccent ? (
          <div className="portal-marketplace-card__identity">
            <span className="portal-marketplace-card__decor portal-marketplace-card__illustration" aria-hidden="true">
              <span className="portal-marketplace-card__illustration-orbit" />
              {planAction?.action === "current_renew"
                ? <Crown />
                : dashboardVariant === 0
                  ? <CalendarDays />
                  : dashboardVariant === 1
                    ? <Gem />
                    : <Crown />}
            </span>
            <div className="portal-marketplace-card__copy">
              <h3 title={title}>{title}</h3>
              <p title={offer.summary[locale]}>{offer.summary[locale]}</p>
            </div>
          </div>
        ) : (
          <div className="portal-marketplace-card__head">
            <h3 title={title}>{title}</h3>
            <span aria-hidden="true" className="portal-marketplace-card__mark">
              {isCurrent
                ? <Crown />
                : delivery?.kind === "data_pack"
                  ? <Database />
                  : <Layers />}
            </span>
          </div>
        )}
        <dl className="portal-marketplace-card__price">
          <dt>{zh ? "价格" : "Price"}</dt>
          <dd>
            <span className="portal-marketplace-card__amount">{offer.baseCoinUnits}</span>{" "}
            <span className="portal-marketplace-card__unit">Coins</span>
          </dd>
        </dl>
        {!dashboardAccent ? (
          <>
            <MarketplaceCardFeatures
              annual={delivery?.kind === "subscription_plan" && delivery.durationDays >= 365}
              locale={locale}
            />
            {delivery ? (
              <div className="portal-marketplace-card__benefits">
                {delivery.kind === "subscription_plan" ? (
                  <>
                    <span>
                      <Check aria-hidden="true" />
                      {zh ? `每月 ${delivery.monthlyTrafficGb} GB 流量` : `${delivery.monthlyTrafficGb} GB monthly data`}
                    </span>
                    <span>
                      <Check aria-hidden="true" />
                      {zh ? `有效期 ${delivery.durationDays} 天` : `${delivery.durationDays} days`}
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      <Check aria-hidden="true" />
                      {`${delivery.trafficGb} GB`}
                    </span>
                    <span>
                      <Check aria-hidden="true" />
                      {zh ? "永不过期" : "Never expires"}
                    </span>
                  </>
                )}
              </div>
            ) : null}
            {infoText ? (
              <p className="portal-marketplace-card__info" title={infoText}>
                <Check aria-hidden="true" />
                {infoText}
              </p>
            ) : null}
            <MarketplaceRegionFlags locale={locale} />
          </>
        ) : null}
        {currentText ? (
          <p className="portal-marketplace-card__context" title={currentText}>{currentText}</p>
        ) : null}
        <div className="portal-marketplace-card__actions">
          <button
            aria-label={`${primaryLabel}${zh ? "：" : ": "}${title}`}
            className="portal-marketplace-card__purchase"
            type="button"
            aria-busy={showLoading || undefined}
            disabled={busy || (planAction?.action === "unavailable" && !buyMore)}
            onClick={(event) => {
              setClicked(true);
              onPrimary(event);
            }}
            title={planAction ? downgradeTitle(planAction, locale) : undefined}
          >
            {showLoading ? (
              <>
                <LoaderCircle aria-hidden="true" className="portal-marketplace-card__spinner" />
                {zh ? "正在处理…" : "Processing…"}
              </>
            ) : dashboardAccent && !planAction
              ? mode === "purchase"
                ? (zh ? "立即购买" : "Buy now")
                : (zh ? "立即预约" : "Reserve now")
              : primaryLabel}
            {dashboardAccent ? <ArrowUpRight aria-hidden="true" /> : null}
          </button>
        </div>
        {dashboardAccent && unavailableReasonText ? (
          <p className="portal-marketplace-card__reason" title={unavailableReasonText}>{unavailableReasonText}</p>
        ) : null}
      </article>
    </li>
  );
}
