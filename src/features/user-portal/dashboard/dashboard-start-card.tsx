import { Globe2, MonitorSmartphone, Rocket, ShieldCheck, Star } from "lucide-react";
import { portalAssetPath } from "../portal-entry";

type DashboardStartCardProps = {
  locale: "zh" | "en";
  onStartUsing: () => void;
  recommended?: boolean;
};

export function DashboardStartCard({
  locale,
  onStartUsing,
  recommended = false
}: DashboardStartCardProps) {
  const zh = locale === "zh";

  return (
    <article className="portal-v2-panel portal-v2-dashboard-start">
      <div className="portal-v2-panel-header">
        <div className="portal-dashboard-heading">
          <span className="portal-dashboard-header-icon" aria-hidden="true">{recommended ? <Star /> : <Rocket />}</span>
          <div>
            <span className="portal-card-label">{recommended ? (zh ? "客户端推荐" : "Recommended clients") : (zh ? "客户端连接" : "Client connection")}</span>
            <h3>{recommended ? (zh ? "推荐使用" : "Recommended") : (zh ? "订阅使用指南" : "Subscription guide")}</h3>
          </div>
        </div>
      </div>
      {recommended ? (
        <div className="portal-v2-start-body">
          <div className="portal-v2-start-copy">
            <p className="portal-recommend-heading">{zh ? "多端客户端，轻松连接飞连VPN" : "Connect to FlyLink VPN across devices"}</p>
            <p className="portal-recommend-description">{zh ? "下载客户端，导入订阅链接，即可开始使用。" : "Download a client, import your subscription link, and start using it."}</p>
            <button className="portal-primary-button" type="button" onClick={onStartUsing}>
              {zh ? "查看订阅使用指南" : "View subscription guide"}
            </button>
            <ul className="portal-v2-start-points">
              <li><Globe2 aria-hidden="true" />{zh ? "多平台支持" : "Multiple platforms"}</li>
              <li><ShieldCheck aria-hidden="true" />{zh ? "安全连接" : "Secure connection"}</li>
              <li><MonitorSmartphone aria-hidden="true" />{zh ? "导入指导" : "Import guidance"}</li>
            </ul>
          </div>
          <span className="portal-v2-start-illustration" aria-hidden="true">
            <img src={portalAssetPath("portal-brand-robot.webp")} alt="" width="96" height="96" loading="lazy" decoding="async" />
          </span>
        </div>
      ) : (
        <>
          <p>{zh ? "下载客户端，导入订阅链接，即可开始使用。" : "Download a client, import your subscription link, and start using it."}</p>
          <button className="portal-primary-button" type="button" onClick={onStartUsing}>
            {zh ? "启动飞连VPN" : "Launch FlinkVPN"}
          </button>
          <ul className="portal-v2-start-points">
            <li><Globe2 aria-hidden="true" />{zh ? "全球加速" : "Global acceleration"}</li>
            <li><ShieldCheck aria-hidden="true" />{zh ? "稳定安全" : "Stable and secure"}</li>
            <li><MonitorSmartphone aria-hidden="true" />{zh ? "多端支持" : "Multi-device support"}</li>
          </ul>
        </>
      )}
    </article>
  );
}
