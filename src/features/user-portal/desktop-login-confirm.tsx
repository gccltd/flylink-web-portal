import { ArrowRight } from "lucide-react";
import type { PublicLocale } from "../../shared/public/public-locale";
import type { PublicTheme } from "./public-locale-switch";
import { AuthV21Shell, type AuthV21AdsConsentPanel } from "./auth-v21-shell";

// Consent page for the desktop web-login handoff. Rendering this page
// never calls the backend: the one-time code is minted only by the
// explicit confirm click, so a phishing link that merely opens the
// portal cannot authorize a desktop session by itself.
export function DesktopLoginConfirmPage({
  locale,
  onLocaleChange,
  theme,
  onThemeChange,
  email,
  invalid,
  pending,
  error,
  onConfirm,
  onCancel,
  AdsConsentPanel,
}: {
  locale: PublicLocale;
  onLocaleChange: (locale: PublicLocale) => void;
  theme: PublicTheme;
  onThemeChange: (theme: PublicTheme) => void;
  email: string;
  invalid: boolean;
  pending: boolean;
  error: string;
  onConfirm: () => void;
  onCancel: () => void;
  AdsConsentPanel?: AuthV21AdsConsentPanel;
}) {
  const zh = locale === "zh";
  return (
    <AuthV21Shell
      locale={locale}
      onLocaleChange={onLocaleChange}
      theme={theme}
      onThemeChange={onThemeChange}
      variant="shield"
      heroTitle={zh
        ? <>安全连接，<span className="auth-v21-accent">隐私优先。</span></>
        : <>Secure connection, <span className="auth-v21-accent">privacy first.</span></>}
      heroSubtitle={zh
        ? "登录用户中心，查看流量、套餐和订单。"
        : "Sign in to your user center to check data, plans and orders."}
      ariaLabel={zh ? "桌面客户端登录确认" : "Desktop client sign-in confirmation"}
      AdsConsentPanel={AdsConsentPanel}
    >
      <div className="portal-login-form-card">
        <h1 className="auth-v21-card-title">
          {invalid
            ? (zh ? "登录请求无效" : "Invalid sign-in request")
            : (zh ? "确认登录桌面客户端" : "Confirm desktop client sign-in")}
        </h1>
        {invalid ? (
          <>
            <p className="auth-v21-card-subtitle" role="alert">
              {zh
                ? "这个桌面登录请求不完整或已损坏，没有向服务器发送任何请求。请回到桌面客户端重新点击「在用户中心登录」。"
                : "This desktop sign-in request is incomplete or damaged, and nothing was sent to the server. Go back to the desktop client and choose “Sign in via user center” again."}
            </p>
            <button className="portal-login-secondary" type="button" onClick={onCancel}>
              {zh ? "返回用户中心" : "Back to user center"}
            </button>
          </>
        ) : (
          <>
            <p className="auth-v21-card-subtitle">
              {zh
                ? <>桌面客户端请求使用账号 <strong>{email}</strong> 登录。</>
                : <>The desktop client is requesting sign-in as <strong>{email}</strong>.</>}
            </p>
            <p role="alert" className="portal-login-error">
              {zh
                ? "仅当你刚刚在自己的桌面客户端点击了「在用户中心登录」时才确认。如果不是你发起的，请取消——确认后对方将能以你的账号登录桌面客户端。"
                : "Only confirm if you just chose “Sign in via user center” in your own desktop client. If you did not start this, cancel — confirming lets the requester sign in to the desktop client as you."}
            </p>
            {error ? <div className="alert alert-error portal-login-error">{error}</div> : null}
            <button
              className="portal-login-submit"
              type="button"
              disabled={pending}
              onClick={onConfirm}
            >
              {pending
                ? (zh ? "正在确认…" : "Confirming…")
                : (zh ? "确认登录桌面客户端" : "Confirm desktop sign-in")}
              <ArrowRight size={18} aria-hidden="true" />
            </button>
            <button
              className="portal-login-secondary"
              type="button"
              disabled={pending}
              onClick={onCancel}
            >
              {zh ? "取消" : "Cancel"}
            </button>
          </>
        )}
      </div>
    </AuthV21Shell>
  );
}
