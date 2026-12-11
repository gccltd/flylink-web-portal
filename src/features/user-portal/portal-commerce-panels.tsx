import {
  useEffect,
  useState
} from "react";
import { Layers } from "lucide-react";
import {
  PortalCoinCommerceClientError,
  type PortalCoinCommerceClientErrorCode,
  type PortalCoinCommerceClient,
  type PortalCommerceModel,
  type PortalCommerceModelClient,
  type PortalCoinOffer,
  type PortalPlanSwitchState,
  type PortalWalletFirstCommerceClient
} from "./commerce";
import { MarketplaceOfferCard, type MarketplacePlanAction } from "./marketplace-offer-card";
import { isPortalWebPath } from "./portal-entry";
import { portalCoinCommerceErrorText as safeCommerceErrorText } from "./commerce/commerce-error-presentation";

export type PortalCommerceLocale = "zh" | "en";

// eslint-disable-next-line react-refresh/only-export-components -- shared by the dashboard card and the lazy marketplace panel
export function isChinese(locale: PortalCommerceLocale) {
  return locale === "zh";
}

// eslint-disable-next-line react-refresh/only-export-components -- shared by the dashboard card and the lazy marketplace panel
export function safeCommerceFailure(error: unknown): {
  errorCode: PortalCoinCommerceClientErrorCode;
  retryable: boolean;
} {
  if (error instanceof PortalCoinCommerceClientError) {
    return {
      errorCode: error.code,
      retryable: error.retryable
    };
  }
  return {
    errorCode: "commerce_request_failed",
    retryable: true
  };
}

/**
 * Shared plan-switch gate for the legacy Marketplace view and the
 * dashboard marketplace card. Switch labels apply only when there is a
 * current plan or a blocking plan-switch reason. With no subscription (or
 * an expired plan) the endpoint returns current: null and every offer as
 * unavailable + reasonCode null, which per the plan-switch contract means
 * ordinary purchase — not "unavailable". Returning undefined there keeps
 * the card buyable with its plain purchase label instead of showing every
 * card as "暂不可切换".
 */
// eslint-disable-next-line react-refresh/only-export-components -- shared by the dashboard card and the lazy marketplace panel
export function planSwitchActionsVisible(planSwitchState: PortalPlanSwitchState | null): boolean {
  if (!planSwitchState) return false;
  if (planSwitchState.current) return true;
  return planSwitchState.offers.some((item) => (
    typeof item.reasonCode === "string" && item.reasonCode.startsWith("plan_switch_")
  ));
}

// eslint-disable-next-line react-refresh/only-export-components -- shared by the dashboard card and the lazy marketplace panel
export function resolvePlanActionFor(
  offer: PortalCoinOffer,
  planSwitchState: PortalPlanSwitchState | null,
  offers: PortalCoinOffer[],
  locale: PortalCommerceLocale
): MarketplacePlanAction | undefined {
  if (!planSwitchActionsVisible(planSwitchState) || !planSwitchState) return undefined;
  const entry = planSwitchState.offers.find((item) => item.offerRef === offer.offerRef);
  if (!entry) return undefined;
  const currentOffer = planSwitchState.current
    ? offers.find((item) => item.offerRef === planSwitchState.current?.offerRef)
    : null;
  return {
    action: entry.action,
    chargeUnits: entry.chargeUnits,
    effectiveAt: entry.effectiveAt,
    reasonCode: entry.reasonCode,
    currentTitle: currentOffer
      ? currentOffer.title[locale]
      : planSwitchState.current?.offerRef ?? null,
    currentValidUntil: planSwitchState.current?.validUntil ?? null
  };
}

export type DashboardMarketplaceCardProps = {
  commerceClient: PortalCoinCommerceClient | null;
  commerceModelClient?: PortalCommerceModelClient | null;
  walletFirstCommerceClient?: PortalWalletFirstCommerceClient | null;
  locale: PortalCommerceLocale;
  onOpenMarketplace: () => void;
  sessionGeneration?: number;
  sessionRef: string | null;
};

type DashboardCatalogState =
  | { status: "loading"; offers: PortalCoinOffer[] }
  | { status: "ready"; offers: PortalCoinOffer[] }
  | { status: "unavailable"; offers: PortalCoinOffer[] }
  | {
      status: "error";
      offers: PortalCoinOffer[];
      errorCode: PortalCoinCommerceClientErrorCode;
      retryable: boolean;
    };

/**
 * Dashboard "套餐商城" card. Offers, prices and switch labels all come
 * from the server catalog + plan-switch state, exactly like the
 * Marketplace view; the card only opens the Marketplace view, it never
 * starts a purchase itself. Wallet-first accounts have no plan-switch
 * state endpoint, so their cards render without switch labels and the
 * server preview in the Marketplace view remains the gate.
 */
export function DashboardMarketplaceCard({
  commerceClient,
  commerceModelClient = null,
  walletFirstCommerceClient = null,
  locale,
  onOpenMarketplace,
  sessionGeneration = 0,
  sessionRef
}: DashboardMarketplaceCardProps) {
  const zh = isChinese(locale);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [model, setModel] = useState<PortalCommerceModel | "pending" | "error">(() => (
    commerceModelClient && sessionRef ? "pending" : "legacy"
  ));
  const [catalog, setCatalog] = useState<DashboardCatalogState>(() => (
    commerceClient && sessionRef
      ? { status: "loading", offers: [] }
      : { status: "unavailable", offers: [] }
  ));
  const [planSwitchState, setPlanSwitchState] = useState<PortalPlanSwitchState | null>(null);

  useEffect(() => {
    if (!commerceModelClient) {
      setModel("legacy");
      return undefined;
    }
    if (!sessionRef) {
      setModel("error");
      return undefined;
    }
    let cancelled = false;
    setModel("pending");
    void commerceModelClient.getCommerceModel({ sessionRef }).then((nextModel) => {
      if (!cancelled) setModel(nextModel);
    }).catch(() => {
      if (!cancelled) setModel("error");
    });
    return () => {
      cancelled = true;
    };
  }, [commerceModelClient, sessionGeneration, sessionRef]);

  useEffect(() => {
    if (model === "pending") {
      setCatalog({ status: "loading", offers: [] });
      return undefined;
    }
    if (model === "error" || !sessionRef) {
      setCatalog(model === "error"
        ? { status: "error", offers: [], errorCode: "commerce_unavailable", retryable: true }
        : { status: "unavailable", offers: [] });
      return undefined;
    }
    const client = model === "wallet_first_unique_v1" ? walletFirstCommerceClient : commerceClient;
    if (!client) {
      setCatalog({ status: "unavailable", offers: [] });
      return undefined;
    }
    let cancelled = false;
    setCatalog({ status: "loading", offers: [] });
    setPlanSwitchState(null);
    void client.listOffers({ sessionRef }).then((offers) => {
      if (!cancelled) setCatalog({ status: "ready", offers });
    }).catch((error: unknown) => {
      if (!cancelled) setCatalog({ status: "error", offers: [], ...safeCommerceFailure(error) });
    });
    // Legacy only, single read: the Marketplace view owns the polling
    // loop and the pending-switch banner; the card shows the state once.
    if (model === "legacy" && commerceClient && typeof commerceClient.readPlanSwitchState === "function") {
      void commerceClient.readPlanSwitchState({ sessionRef }).then((state) => {
        if (!cancelled) setPlanSwitchState(state);
      }).catch(() => {
        if (!cancelled) setPlanSwitchState(null);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [commerceClient, model, refreshRevision, sessionGeneration, sessionRef, walletFirstCommerceClient]);

  const planOffers = catalog.offers.filter((offer) => offer.category === "plan");
  const visiblePlanOffers = isPortalWebPath() ? planOffers.slice(0, 3) : planOffers;

  return (
    <article className="portal-v2-panel portal-v2-dashboard-marketplace">
      <div className="portal-v2-panel-header">
        <div className="portal-dashboard-heading">
          <span className="portal-dashboard-header-icon" aria-hidden="true"><Layers /></span>
          <div>
            <span className="portal-card-label">{zh ? "服务套餐" : "Plans & services"}</span>
            <h3>{zh ? "套餐商城" : "Plan marketplace"}</h3>
          </div>
        </div>
        <button className="portal-link-button" type="button" onClick={onOpenMarketplace}>
          {zh ? "去商城" : "Go to Marketplace"}
        </button>
      </div>
      {catalog.status === "loading" ? (
        <p role="status">{zh ? "正在加载套餐…" : "Loading plans…"}</p>
      ) : null}
      {catalog.status === "unavailable" ? (
        <p role="status">{zh ? "套餐暂时不可用，请稍后再试。" : "Plans are temporarily unavailable. Please try again later."}</p>
      ) : null}
      {catalog.status === "error" ? (
        <div role="alert">
          <p>{safeCommerceErrorText(catalog.errorCode, locale)}</p>
          {catalog.retryable ? (
            <button type="button" onClick={() => setRefreshRevision((revision) => revision + 1)}>
              {zh ? "重试" : "Retry"}
            </button>
          ) : null}
        </div>
      ) : null}
      {catalog.status === "ready" && planOffers.length === 0 ? (
        <p role="status">{zh ? "当前没有可用套餐。" : "No plans are currently available."}</p>
      ) : null}
      {catalog.status === "ready" && planOffers.length > 0 ? (
        <ul className="portal-marketplace-grid">
          {visiblePlanOffers.map((offer, index) => (
            <MarketplaceOfferCard
              dashboardVariant={(index % 3) as 0 | 1 | 2}
              busy={false}
              dashboardAccent={isPortalWebPath()}
              key={offer.offerRef}
              locale={locale}
              mode={model === "wallet_first_unique_v1" ? "reserve" : "purchase"}
              offer={offer}
              planAction={model === "legacy"
                ? resolvePlanActionFor(offer, planSwitchState, catalog.offers, locale)
                : undefined}
              onPrimary={onOpenMarketplace}
            />
          ))}
        </ul>
      ) : null}
    </article>
  );
}
