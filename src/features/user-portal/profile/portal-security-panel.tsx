import { ShieldCheck } from "lucide-react";

export type PortalSecurityPanelProps = {
  locale: "zh" | "en";
  authenticatorBound: boolean;
  authenticatorPending: boolean;
  passkeyExported?: boolean;
  passkeyPending?: boolean;
  passkeyError?: string;
  onStartAuthenticatorEnrollment: () => Promise<void>;
  onExportPasskey?: () => Promise<void>;
};

function text(locale: PortalSecurityPanelProps["locale"], zh: string, en: string) {
  return locale === "en" ? en : zh;
}

export function PortalSecurityPanel({
  locale,
  authenticatorBound,
  authenticatorPending,
  onStartAuthenticatorEnrollment
}: PortalSecurityPanelProps) {
  return (
    <div className="portal-security-panel">
      <div className="portal-section-heading compact">
        <ShieldCheck aria-hidden="true" />
        <div>
          <span className="portal-card-label">{text(locale, "安全", "Security")}</span>
          <h3>{text(locale, "安全设置", "Security settings")}</h3>
          <p>
            {text(
              locale,
              "身份验证器需要扫码并输入 6 位码后才会显示已绑定。",
              "Authenticator is marked bound only after scanning and entering a 6-digit code."
            )}
          </p>
        </div>
      </div>

      <div className="portal-security-list">
        <div className="portal-security-row">
          <div>
            <strong>{text(locale, "身份验证器", "Authenticator")}</strong>
            <small>
              {text(
                locale,
                "绑定身份验证器应用后，后续可作为增强登录因子。",
                "After binding an authenticator app, it can be used as an enhanced sign-in factor."
              )}
            </small>
          </div>
          <span className={`portal-security-status${authenticatorBound ? " enabled" : ""}`}>
            {authenticatorBound ? text(locale, "已绑定", "Bound") : text(locale, "未绑定", "Not bound")}
          </span>
          <button
            className="portal-security-action"
            type="button"
            disabled={authenticatorPending || authenticatorBound}
            onClick={onStartAuthenticatorEnrollment}
          >
            {authenticatorBound
              ? text(locale, "身份验证器已绑定", "Authenticator bound")
              : text(locale, "绑定身份验证器", "Bind authenticator")}
          </button>
        </div>

      </div>
    </div>
  );
}
