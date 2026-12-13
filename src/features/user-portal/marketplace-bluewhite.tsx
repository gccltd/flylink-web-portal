// Marketplace blue-white shared pieces (Yi, 2026-12-12 card refine):
// page header, in-card product features, subscription notice bar and
// the unified three-card skeleton, shared by the legacy and
// wallet-first marketplace panels so both commerce models render the
// same page. Copy is limited to claims the product already makes
// elsewhere in the portal: stable/high-speed service and multi-device
// connection (dashboard start card, referral copy), encrypted account
// access (portal trust items), and renewal rules from the purchase
// dialog (renewal takes effect immediately, stacking queues after the
// current plan). There is no auto-renewal charge rule, so nothing
// here promises automatic renewal.
import { Crown, Gauge, Info, MonitorSmartphone, RefreshCw, ShieldCheck } from "lucide-react";
import { formatPortalDateTime } from "./portal-commerce-presentation";

export function MarketplaceBlueWhiteHeader({
  currentPlanTitle = null,
  currentPlanValidUntil = null,
  locale
}: {
  currentPlanTitle?: string | null;
  currentPlanValidUntil?: string | null;
  locale: "zh" | "en";
}) {
  const zh = locale === "zh";
  return (
    <header className="portal-marketplace-header">
      <h2>{zh ? "套餐商城" : "Marketplace"}</h2>
      <p>{zh ? "管理当前套餐，选购适合你的流量方案。" : "Manage your current plan and pick the data plan that fits you."}</p>
      {currentPlanTitle && currentPlanValidUntil ? (
        <p className="portal-marketplace-header__current">
          <Crown aria-hidden="true" />
          {zh
            ? `当前套餐：${currentPlanTitle}，有效期至 ${formatPortalDateTime(currentPlanValidUntil, locale)}`
            : `Current plan: ${currentPlanTitle}, expires ${formatPortalDateTime(currentPlanValidUntil, locale)}`}
        </p>
      ) : null}
    </header>
  );
}

const FEATURES = {
  speed: {
    icon: Gauge,
    zh: ["高速稳定", "稳定高速的连接服务"],
    en: ["Fast and stable", "A stable, high-speed connection"]
  },
  privacy: {
    icon: ShieldCheck,
    zh: ["安全隐私", "账户访问已加密"],
    en: ["Secure and private", "Encrypted account access"]
  },
  devices: {
    icon: MonitorSmartphone,
    zh: ["多端支持", "手机、电脑多设备连接"],
    en: ["Multi-device", "Connect phones and computers"]
  },
  renew: {
    icon: RefreshCw,
    zh: ["随时续费", "续费立即生效，可叠加购买"],
    en: ["Renew anytime", "Renewals apply at once; stacking supported"]
  }
} as const;

/**
 * Three product features inside every plan card. Annual plans swap
 * the multi-device line for the renewal line, per the confirmed
 * concept; monthly plans and data packs keep multi-device.
 */
export function MarketplaceCardFeatures({
  annual,
  locale
}: {
  annual: boolean;
  locale: "zh" | "en";
}) {
  const zh = locale === "zh";
  const items = annual
    ? [FEATURES.speed, FEATURES.privacy, FEATURES.renew]
    : [FEATURES.speed, FEATURES.privacy, FEATURES.devices];
  return (
    <ul
      className="portal-marketplace-card__features"
      aria-label={zh ? "产品特性" : "Product features"}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const [title, text] = zh ? item.zh : item.en;
        return (
          <li key={title}>
            <Icon aria-hidden="true" />
            <span>
              <strong>{title}</strong>
              <small>{text}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Single subscription-notice bar under the plan cards. A pending
 * switch (downgrade/upgrade already scheduled) is folded into this
 * bar with its real effective time instead of a separate banner;
 * with nothing pending it shows the default stacking rule.
 */
export function MarketplaceSubscriptionNotice({
  locale,
  pendingText = null
}: {
  locale: "zh" | "en";
  pendingText?: string | null;
}) {
  const zh = locale === "zh";
  return (
    <div className="portal-marketplace-notice" role="note">
      <Info aria-hidden="true" />
      <strong>{zh ? "订阅须知：" : "Subscription notes:"}</strong>
      <span>
        {pendingText
          ?? (zh
            ? "新购套餐将在当前套餐到期后生效，支持叠加购买；套餐变更（升级/降级）将在到期后自动生效。"
            : "New plans take effect after your current plan ends and can be stacked; plan changes (upgrade/downgrade) apply automatically at period end.")}
      </span>
    </div>
  );
}

/**
 * Unified first-load skeleton: three card-shaped placeholders with
 * the final card geometry, so the catalog, plan state and badges
 * appear in one render with no layout shift or partial cards.
 */
export function MarketplaceSkeleton({ locale }: { locale: "zh" | "en" }) {
  const zh = locale === "zh";
  return (
    <div
      aria-label={zh ? "正在加载商城…" : "Loading the Marketplace…"}
      aria-live="polite"
      className="portal-marketplace-skeleton"
      data-state="loading"
      role="status"
    >
      <span className="portal-marketplace-skeleton__sr">
        {zh ? "正在加载商城…" : "Loading the Marketplace…"}
      </span>
      {[0, 1, 2].map((index) => (
        <div aria-hidden="true" className="portal-marketplace-skeleton__card" key={index}>
          <span className="portal-marketplace-skeleton__line portal-marketplace-skeleton__line--title" />
          <span className="portal-marketplace-skeleton__line portal-marketplace-skeleton__line--price" />
          <span className="portal-marketplace-skeleton__line" />
          <span className="portal-marketplace-skeleton__line" />
          <span className="portal-marketplace-skeleton__line" />
          <span className="portal-marketplace-skeleton__line portal-marketplace-skeleton__line--short" />
          <span className="portal-marketplace-skeleton__button" />
        </div>
      ))}
    </div>
  );
}
