import { ArrowUpRight, CalendarDays, Crown, Gem } from "lucide-react";
import type { MouseEvent } from "react";
import type {
  PortalCoinCommerceClientErrorCode,
  PortalCoinOffer,
  PortalPlanSwitchAction
} from "./commerce/api-contract";
import { portalCoinCommerceErrorText } from "./commerce/commerce-error-presentation";
import {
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
    const date = planAction.effectiveAt
      ? formatPortalDateTime(planAction.effectiveAt, locale)
      : "";
    return zh
      ? `期末降级（${date} 生效）`
      : `Downgrade at period end (effective ${date})`;
  }
  return zh ? "暂不可切换" : "Plan change unavailable";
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
  const currentText = planAction?.currentTitle && planAction.currentValidUntil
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
          <span className="portal-marketplace-card__badge">{badgeText}</span>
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
          <h3 title={title}>{title}</h3>
        )}
        <dl className="portal-marketplace-card__price">
          <dt>{zh ? "价格" : "Price"}</dt>
          <dd>
            <span className="portal-marketplace-card__amount">{offer.baseCoinUnits}</span>{" "}
            <span className="portal-marketplace-card__unit">Coins</span>
          </dd>
        </dl>
        {!dashboardAccent ? <p title={offer.summary[locale]}>{offer.summary[locale]}</p> : null}
        {currentText ? (
          <p className={dashboardAccent ? "portal-marketplace-card__context" : "portal-marketplace-card__context"} title={currentText}>{currentText}</p>
        ) : null}
        <div className="portal-marketplace-card__actions">
          <button
            aria-label={`${primaryLabel}${zh ? "：" : ": "}${title}`}
            className="portal-marketplace-card__purchase"
            type="button"
            disabled={busy || (planAction?.action === "unavailable" && !buyMore)}
            onClick={onPrimary}
          >
            {dashboardAccent && !planAction
              ? mode === "purchase"
                ? (zh ? "立即购买" : "Buy now")
                : (zh ? "立即预约" : "Reserve now")
              : primaryLabel}
            {dashboardAccent ? <ArrowUpRight aria-hidden="true" /> : null}
          </button>
          {!dashboardAccent && unavailableReasonText ? <p className="portal-marketplace-card__reason" title={unavailableReasonText}>{unavailableReasonText}</p> : null}
        </div>
        {dashboardAccent && unavailableReasonText ? (
          <p className="portal-marketplace-card__reason" title={unavailableReasonText}>{unavailableReasonText}</p>
        ) : null}
      </article>
    </li>
  );
}
