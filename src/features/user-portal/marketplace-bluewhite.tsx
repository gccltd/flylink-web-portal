// Marketplace blue-white header + advantage strip (Yi, 2026-12-12),
// shared by the legacy and wallet-first marketplace panels so both
// commerce models render the same page head. Copy is limited to claims
// the product already makes elsewhere in the portal: stable/high-speed
// service and multi-device connection (dashboard start card, referral
// copy), encrypted account access (portal trust items), and renewal
// rules from the purchase dialog (renewal takes effect immediately,
// stacking queues after the current plan). There is no auto-renewal
// charge rule, so the strip never promises automatic renewal.
import { Crown, Gauge, MonitorSmartphone, RefreshCw, ShieldCheck } from "lucide-react";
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

const ADVANTAGES = [
  {
    icon: Gauge,
    zh: ["高速稳定", "稳定高速的连接服务"],
    en: ["Fast and stable", "A stable, high-speed connection"]
  },
  {
    icon: ShieldCheck,
    zh: ["安全隐私", "账户访问已加密"],
    en: ["Secure and private", "Encrypted account access"]
  },
  {
    icon: MonitorSmartphone,
    zh: ["多端支持", "手机、电脑多设备连接"],
    en: ["Multi-device", "Connect phones and computers"]
  },
  {
    icon: RefreshCw,
    zh: ["随时续费", "续费立即生效，可叠加购买"],
    en: ["Renew anytime", "Renewals apply at once; stacking supported"]
  }
] as const;

export function MarketplaceAdvantages({ locale }: { locale: "zh" | "en" }) {
  const zh = locale === "zh";
  return (
    <ul
      className="portal-marketplace-advantages"
      aria-label={zh ? "服务优势" : "Service advantages"}
    >
      {ADVANTAGES.map((item) => {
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
