import { RotateCcw } from "lucide-react";

// Cardless home overview (2026-12-12): greeting, then one row of three
// columns separated by hairlines — plan | traffic | wallet. No card
// containers, no per-section loading, no entrance animation.

type DashboardOverviewDestination = "marketplace" | "wallet" | "orders" | "start";
type DashboardResourceState = "active" | "pending" | "empty";

type DashboardOverviewCardProps = {
  locale: "zh" | "en";
  greeting: string;
  description: string;
  currentPlanLabel: string | null;
  hasCurrentPlan: boolean;
  resourceState: DashboardResourceState;
  resourceReconciliation: boolean;
  resourceExpiry: string;
  remainingDays?: number | null;
  hasTrafficAccess: boolean;
  planTrafficBytes: number;
  trafficUsedBytes?: number | null;
  trafficUsedPercent?: number | null;
  remainingTrafficBytes: number | null;
  remainingTrafficPercent: number;
  trafficHeroLabel: string;
  walletBalance: number | null;
  renewActionLabel?: string;
  onRenewCurrentPlan?: () => void;
  onNavigate: (view: DashboardOverviewDestination) => void;
};

function uiText(locale: "zh" | "en", zh: string, en: string) {
  return locale === "en" ? en : zh;
}

export function DashboardOverviewCard({
  locale,
  greeting,
  description,
  currentPlanLabel,
  hasCurrentPlan,
  resourceState,
  resourceReconciliation,
  resourceExpiry,
  remainingDays = null,
  hasTrafficAccess,
  planTrafficBytes,
  trafficUsedBytes = null,
  trafficUsedPercent = null,
  remainingTrafficBytes,
  trafficHeroLabel,
  walletBalance,
  renewActionLabel,
  onRenewCurrentPlan,
  onNavigate
}: DashboardOverviewCardProps) {
  const usedPercent = trafficUsedPercent !== null
    ? Math.min(100, Math.max(0, trafficUsedPercent))
    : null;
  return (
    <section className="portal-home-overview" aria-label={uiText(locale, "账户总览", "Account overview")}>
      <div className="portal-home-greeting">
        <h2>{greeting}</h2>
        <p>{description}</p>
      </div>
      <div className="portal-home-columns">
        <div className="portal-home-column">
          <span className="portal-home-label">{uiText(locale, "当前套餐", "Current plan")}</span>
          <strong className="portal-home-value">{currentPlanLabel ?? uiText(locale, "未开通套餐", "No active plan")}</strong>
          <small className="portal-home-note">
            {resourceState === "active" ? (
              <>
                <span className="portal-order-status active">{uiText(locale, "使用中", "In use")}</span>
                {" "}{resourceExpiry}
                {remainingDays !== null && remainingDays >= 0
                  ? uiText(locale, ` · 剩余 ${remainingDays} 天`, ` · ${remainingDays} days left`)
                  : null}
              </>
            ) : resourceReconciliation
              ? uiText(locale, "资源状态核对中", "Resource state is being reconciled")
              : uiText(locale, "前往商城开通服务", "Buy a service in the Marketplace")}
          </small>
          <button
            className="portal-home-text-action"
            type="button"
            onClick={onRenewCurrentPlan ?? (() => onNavigate("marketplace"))}
          >
            {resourceState === "active" && hasCurrentPlan
              ? renewActionLabel ?? uiText(locale, "一键续费", "Renew in one tap")
              : uiText(locale, "去商城选套餐", "Browse plans")}
          </button>
        </div>
        <div className="portal-home-column">
          <span className="portal-home-label">{uiText(locale, "流量额度", "Traffic quota")}</span>
          <strong className="portal-home-value portal-kpi-value--numeric">{trafficHeroLabel}</strong>
          {hasTrafficAccess && planTrafficBytes > 0 && usedPercent !== null ? (
            <>
              <div className="portal-home-meter" aria-hidden="true">
                <span style={{ width: usedPercent + "%" }} />
              </div>
              <small className="portal-home-note">
                {uiText(locale, `已使用 ${Math.round(usedPercent)}%`, `${Math.round(usedPercent)}% used`)}
                {trafficUsedBytes !== null && remainingTrafficBytes !== null
                  ? uiText(locale, ` · 剩余 ${Math.round(100 - usedPercent)}%`, ` · ${Math.round(100 - usedPercent)}% left`)
                  : null}
              </small>
            </>
          ) : (
            <small className="portal-home-note">
              {resourceReconciliation
                ? uiText(locale, "核对完成前暂不展示流量数据", "Traffic details are hidden until reconciliation completes")
                : hasTrafficAccess
                  ? uiText(locale, "当前资源接口未提供实时用量", "Live usage is not available from the current resource API")
                  : uiText(locale, "资源开通后显示", "Shown after the resource is active")}
            </small>
          )}
        </div>
        <div className="portal-home-column">
          <span className="portal-home-label">{uiText(locale, "钱包余额", "Wallet balance")}</span>
          <strong className="portal-home-value portal-kpi-value--numeric">
            {walletBalance === null ? "—" : walletBalance + " Coins"}
          </strong>
          <small className="portal-home-note">{uiText(locale, "可用于套餐续费与抵扣", "Usable for plan renewal and credit")}</small>
          <span className="portal-home-actions">
            <button className="portal-home-text-action" type="button" onClick={() => onNavigate("start")}>
              {uiText(locale, "去使用", "Use now")}
            </button>
            <button className="portal-home-text-action" type="button" onClick={() => onNavigate("wallet")}>
              {uiText(locale, "去充值", "Top up")}
            </button>
          </span>
        </div>
      </div>
    </section>
  );
}

/** Unified skeleton: same geometry as the final two-layer layout, plain
 *  hairline placeholders, no card outlines and no spinner. */
export function DashboardHomeSkeleton({ locale }: { locale: "zh" | "en" }) {
  return (
    <div className="portal-home" data-home-phase="LOADING" aria-busy="true"
      aria-label={uiText(locale, "首页加载中", "Loading home")}>
      <div className="portal-home-overview" aria-hidden="true">
        <div className="portal-home-greeting">
          <span className="portal-home-skeleton-line portal-home-skeleton-line--title" />
          <span className="portal-home-skeleton-line portal-home-skeleton-line--subtitle" />
        </div>
        <div className="portal-home-columns">
          {[0, 1, 2].map((index) => (
            <div className="portal-home-column" key={index}>
              <span className="portal-home-skeleton-line portal-home-skeleton-line--label" />
              <span className="portal-home-skeleton-line portal-home-skeleton-line--value" />
              <span className="portal-home-skeleton-line portal-home-skeleton-line--note" />
            </div>
          ))}
        </div>
      </div>
      <div className="portal-home-connect" aria-hidden="true">
        <div className="portal-home-connect__link">
          <span className="portal-home-skeleton-line portal-home-skeleton-line--label" />
          <span className="portal-home-skeleton-line portal-home-skeleton-line--field" />
          <span className="portal-home-skeleton-line portal-home-skeleton-line--note" />
        </div>
        <div className="portal-home-connect__qr">
          <span className="portal-home-skeleton-qr" />
        </div>
        <div className="portal-home-connect__import">
          {[0, 1, 2, 3, 4].map((index) => (
            <span className="portal-home-skeleton-line portal-home-skeleton-line--row" key={index} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function DashboardHomeError({ locale, greeting, onRetry }: {
  locale: "zh" | "en";
  greeting: string;
  onRetry: () => void;
}) {
  return (
    <div className="portal-home" data-home-phase="ERROR">
      <div className="portal-home-overview">
        <div className="portal-home-greeting">
          <h2>{greeting}</h2>
          <p role="alert">{uiText(locale, "首页数据加载失败，请检查网络后重试。", "Home data failed to load. Check your connection and retry.")}</p>
        </div>
        <button className="portal-home-text-action portal-home-retry" type="button" onClick={onRetry}>
          <RotateCcw aria-hidden="true" /> {uiText(locale, "重新加载", "Retry")}
        </button>
      </div>
    </div>
  );
}
