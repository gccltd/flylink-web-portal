import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Lock,
  ShieldCheck,
  Smartphone,
  User,
  UserCog
} from "lucide-react";
import { ModalFrame } from "../../../shared/public/modal-frame";
import { copyText } from "../../../shared/public/clipboard";
import { PortalChangePasswordForm } from "../portal-password-flows";

export type PortalPersonalCenterProfile = {
  authModeLabel: string;
  userRef: string;
  displayName: string;
  registeredAtLabel: string;
};

export type PortalPersonalCenterSecurity = {
  authenticatorBound: boolean;
  authenticatorPending: boolean;
  authenticatorError?: string;
  // LOAD-P1-04: the security read failed during hydration, so the flags
  // above are fallback values, not server-reported state. The panel shows
  // the authenticator / 2FA rows as temporarily unavailable and disables
  // enrollment instead of presenting a false "not bound".
  securityUnavailable?: boolean;
  passwordSet: boolean;
  onStartAuthenticatorEnrollment: () => Promise<void>;
  onChangePassword?: (input: { currentPassword: string; newPassword: string }) => Promise<void>;
};

export type PortalPersonalCenterPanelProps = {
  locale: "zh" | "en";
  profile: PortalPersonalCenterProfile;
  security: PortalPersonalCenterSecurity;
};

function text(locale: PortalPersonalCenterPanelProps["locale"], zh: string, en: string) {
  return locale === "en" ? en : zh;
}

export function PortalPersonalCenterPanel({
  locale,
  profile,
  security
}: PortalPersonalCenterPanelProps) {
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const nickname = profile.displayName && profile.displayName !== profile.userRef
    ? profile.displayName
    : text(locale, "未设置", "Not set");
  const avatarInitial = (profile.displayName || profile.userRef).trim().charAt(0).toUpperCase()
    || text(locale, "账", "A");

  return (
    <section className="portal-use-card">
      <div className="portal-section-heading">
        <UserCog aria-hidden="true" />
        <div>
          <span className="portal-card-label">{text(locale, "个人中心", "Personal center")}</span>
          <h2>{text(locale, "账户与安全", "Account & security")}</h2>
          <p>{text(locale, "统一管理账户资料、安全验证与登录设置。", "Manage account details, security verification, and sign-in settings in one place.")}</p>
        </div>
      </div>

      <div className="portal-account-security-grid">
        <div className="portal-account-security-column">
          <section className="portal-account-security-card" aria-labelledby="portal-account-profile-heading">
            <div className="portal-account-security-card-head">
              <User aria-hidden="true" />
              <div>
                <h3 id="portal-account-profile-heading">{text(locale, "基本资料", "Profile")}</h3>
              </div>
            </div>
            <div className="portal-account-profile">
              <div className="portal-account-avatar" aria-hidden="true">{avatarInitial}</div>
              <dl className="portal-account-rows">
                <div>
                  <dt>{text(locale, "账户邮箱", "Account email")}</dt>
                  <dd>{profile.userRef}</dd>
                </div>
                <div>
                  <dt>{text(locale, "用户ID", "User ID")}</dt>
                  <dd>
                    <span className="portal-account-user-id">{profile.userRef}</span>
                    <CopyUserIdButton locale={locale} userId={profile.userRef} />
                  </dd>
                </div>
                <div>
                  <dt>{text(locale, "昵称", "Nickname")}</dt>
                  <dd>{nickname}</dd>
                </div>
                <div>
                  <dt>{text(locale, "注册时间", "Registered")}</dt>
                  <dd>{profile.registeredAtLabel}</dd>
                </div>
                <div>
                  <dt>{text(locale, "登录方式", "Sign-in method")}</dt>
                  <dd>{profile.authModeLabel}</dd>
                </div>
              </dl>
            </div>
          </section>

          <section className="portal-account-security-card" aria-labelledby="portal-account-password-heading">
            <div className="portal-account-security-card-head">
              <Lock aria-hidden="true" />
              <div>
                <h3 id="portal-account-password-heading">{text(locale, "登录密码", "Sign-in password")}</h3>
                <p>{text(locale, "用于保护您的账户安全，建议定期修改密码。", "Protects your account. Change it regularly.")}</p>
              </div>
            </div>
            <div className="portal-account-status-line">
              {security.passwordSet ? (
                <>
                  <CheckCircle2 className="portal-account-status-good" aria-hidden="true" />
                  <strong>{text(locale, "已设置", "Set")}</strong>
                </>
              ) : (
                <span>{text(locale, "未使用密码登录", "Not signed in with a password")}</span>
              )}
              {security.onChangePassword ? (
                <button
                  className="portal-account-primary"
                  type="button"
                  onClick={() => setPasswordDialogOpen(true)}
                >
                  {text(locale, "修改密码", "Change password")}
                </button>
              ) : null}
            </div>
          </section>
        </div>

        <div className="portal-account-security-column">
          <section className="portal-account-security-card" aria-labelledby="portal-account-authenticator-heading">
            <div className="portal-account-security-card-head">
              <ShieldCheck aria-hidden="true" />
              <div>
                <h3 id="portal-account-authenticator-heading">{text(locale, "身份验证器", "Authenticator")}</h3>
              </div>
              <span className={`portal-security-status${security.authenticatorBound ? " enabled" : ""}`}>
                {security.securityUnavailable
                  ? text(locale, "暂不可用", "Unavailable")
                  : security.authenticatorBound ? text(locale, "已绑定", "Bound") : text(locale, "未绑定", "Not bound")}
              </span>
            </div>
            <div className="portal-account-authenticator-body">
              <span className="portal-account-authenticator-visual" aria-hidden="true">
                <Smartphone />
              </span>
              <p>
                {text(
                  locale,
                  "绑定身份验证器后，登录时需输入 6 位动态验证码，可有效提升账户安全性，防止账号被盗。",
                  "After binding an authenticator, sign-in requires a 6-digit code, which protects the account against theft."
                )}
              </p>
            </div>
            <button
              className="portal-account-primary"
              type="button"
              disabled={security.authenticatorPending || security.authenticatorBound || security.securityUnavailable}
              onClick={() => void security.onStartAuthenticatorEnrollment()}
            >
              {security.authenticatorBound
                ? text(locale, "身份验证器已绑定", "Authenticator bound")
                : security.securityUnavailable
                  ? text(locale, "暂不可用", "Unavailable")
                  : text(locale, "立即绑定", "Bind now")}
            </button>
            {security.securityUnavailable ? (
              <div className="alert alert-error" role="alert">{text(locale, "安全状态暂不可用，请稍后重试。", "Security status is temporarily unavailable. Please try again later.")}</div>
            ) : null}
            {security.authenticatorError ? (
              <div className="alert alert-error" role="alert">{security.authenticatorError}</div>
            ) : null}
          </section>

          <section className="portal-account-security-card" aria-labelledby="portal-account-status-heading">
            <div className="portal-account-security-card-head">
              <ShieldCheck aria-hidden="true" />
              <div>
                <h3 id="portal-account-status-heading">{text(locale, "安全状态", "Security status")}</h3>
                <p>{text(locale, "账户安全概览与重要安全设置状态。", "Overview of key security settings.")}</p>
              </div>
            </div>
            <ul className="portal-account-status-rows">
              <li>
                <Lock aria-hidden="true" />
                <div>
                  <strong>{text(locale, "登录密码", "Sign-in password")}</strong>
                  <small>{text(locale, "用于保护您的账户安全。", "Protects your account.")}</small>
                </div>
                <span className={`portal-security-status${security.passwordSet ? " enabled" : ""}`}>
                  {security.passwordSet ? text(locale, "已设置", "Set") : text(locale, "未使用密码登录", "Not password sign-in")}
                </span>
              </li>
              <li>
                <Smartphone aria-hidden="true" />
                <div>
                  <strong>{text(locale, "双重验证（2FA）", "Two-factor authentication (2FA)")}</strong>
                  <small>{text(locale, "通过身份验证器进行二次验证。", "Second-factor verification via authenticator.")}</small>
                </div>
                <span className={`portal-security-status${security.authenticatorBound ? " enabled" : ""}`}>
                  {security.securityUnavailable
                    ? text(locale, "暂不可用", "Unavailable")
                    : security.authenticatorBound ? text(locale, "已绑定", "Bound") : text(locale, "未绑定", "Not bound")}
                </span>
              </li>
            </ul>
          </section>
        </div>
      </div>

      {passwordDialogOpen && security.onChangePassword ? (
        <ModalFrame
          closeLabel={text(locale, "取消", "Cancel")}
          onClose={() => setPasswordDialogOpen(false)}
          subtitle={text(locale, "输入当前密码后设置新密码。", "Enter your current password to set a new one.")}
          title={text(locale, "修改密码", "Change password")}
          titleId="portal-change-password-title"
        >
          <PortalChangePasswordForm locale={locale} onChangePassword={security.onChangePassword} />
        </ModalFrame>
      ) : null}
    </section>
  );
}

function CopyUserIdButton({
  locale,
  userId
}: {
  locale: PortalPersonalCenterPanelProps["locale"];
  userId: string;
}) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  async function copy() {
    setCopyFailed(false);
    try {
      if (!(await copyText(userId))) throw new Error("clipboard_unavailable");
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFailed(true);
    }
  }

  return (
    <span className="portal-account-copy-wrap">
      <button
        className="portal-account-copy"
        type="button"
        onClick={() => void copy()}
        aria-label={copied
          ? text(locale, "用户ID已复制", "User ID copied")
          : text(locale, "复制用户ID", "Copy user ID")}
      >
        <Copy aria-hidden="true" />
        {copied ? text(locale, "已复制", "Copied") : text(locale, "复制", "Copy")}
      </button>
      {copyFailed ? (
        <small role="alert">{text(locale, "复制失败，请手动选择复制。", "Copy failed. Select the text manually.")}</small>
      ) : null}
    </span>
  );
}
