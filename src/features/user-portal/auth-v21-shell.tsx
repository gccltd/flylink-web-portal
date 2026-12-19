import { ArrowLeft, CircleHelp, Globe, Moon, Sun } from "lucide-react";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { publicAssetUrl } from "../../shared/public-asset";
import type { PublicLocale } from "../../shared/public/public-locale";
import type { PublicTheme } from "./public-locale-switch";

/**
 * FlinkVPN user-center V2.1 auth shell (desktop concept 1440x900):
 * top bar with brand + user center, hero copy and glass illustration on
 * the left, one white form card on the right, footer links below.
 * Business logic stays in the login / registration pages; this shell
 * only owns layout, header/footer chrome and the ads-consent entry.
 *
 * The footer "广告统计设置" entry opens the existing consent panel
 * (site surface, same cookie keys) on demand. The panel is mounted
 * only after the first footer click, so no new automatic prompt is
 * introduced on the auth pages and the consent mechanism, keys and
 * attribution gating are unchanged.
 */
export type AuthV21AdsConsentPanel = ComponentType<{
  locale?: "zh" | "en" | "auto";
  surface?: "site" | "portal";
  openSignal?: number;
}>;

const shellCopy = {
  zh: {
    userCenter: "用户中心",
    backToSite: "返回官网",
    languageToggle: "EN",
    languageLabel: "Switch to English",
    themeToDark: "夜间主题",
    themeToLight: "日间主题",
    help: "帮助中心",
    terms: "服务条款",
    privacy: "隐私政策",
    adsSettings: "广告统计设置",
    footerLabel: "页脚链接"
  },
  en: {
    userCenter: "User Center",
    backToSite: "Back to website",
    languageToggle: "中文",
    languageLabel: "切换到中文",
    themeToDark: "Dark theme",
    themeToLight: "Light theme",
    help: "Help center",
    terms: "Terms of service",
    privacy: "Privacy policy",
    adsSettings: "Ad measurement settings",
    footerLabel: "Footer links"
  }
} as const;

export function AuthV21Shell({
  locale,
  onLocaleChange,
  theme,
  onThemeChange,
  variant,
  heroTitle,
  heroSubtitle,
  ariaLabel,
  AdsConsentPanel,
  children
}: {
  locale: PublicLocale;
  onLocaleChange: (locale: PublicLocale) => void;
  theme?: PublicTheme;
  onThemeChange?: (theme: PublicTheme) => void;
  variant: "shield" | "envelope";
  heroTitle: ReactNode;
  heroSubtitle: string;
  ariaLabel: string;
  AdsConsentPanel?: AuthV21AdsConsentPanel;
  children: ReactNode;
}) {
  const copy = shellCopy[locale];
  const [consentMounted, setConsentMounted] = useState(false);
  const [consentOpenSignal, setConsentOpenSignal] = useState(0);

  // Mount first (signal 0), then bump the signal so the panel's own
  // footer-reopen path shows it with the real stored decision.
  useEffect(() => {
    if (consentMounted && consentOpenSignal === 0) {
      setConsentOpenSignal(1);
    }
  }, [consentMounted, consentOpenSignal]);

  function openAdsSettings() {
    if (!consentMounted) {
      setConsentMounted(true);
    } else {
      setConsentOpenSignal((signal) => signal + 1);
    }
  }

  const illustration = variant === "shield"
    ? "assets/account-v21/auth-shield.webp"
    : "assets/account-v21/auth-envelope.webp";

  return (
    <main className="auth-v21" data-portal-theme={theme ?? "light"}>
      <header className="auth-v21-header">
        <div className="auth-v21-brand">
          <img
            className="auth-v21-brand-mark"
            src={publicAssetUrl("portal-brand-f.webp")}
            alt=""
            aria-hidden="true"
          />
          <strong>FlinkVPN</strong>
          <span className="auth-v21-brand-divider" aria-hidden="true" />
          <span className="auth-v21-brand-section">{copy.userCenter}</span>
        </div>
        <nav className="auth-v21-header-actions" aria-label={copy.userCenter}>
          <a
            className="auth-v21-header-link"
            href={locale === "en" ? "https://flinkvpn.com/en" : "https://flinkvpn.com/"}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {copy.backToSite}
          </a>
          <span className="auth-v21-header-divider" aria-hidden="true" />
          <button
            type="button"
            className="auth-v21-header-link auth-v21-language-toggle"
            aria-label={copy.languageLabel}
            onClick={() => onLocaleChange(locale === "zh" ? "en" : "zh")}
          >
            <Globe size={17} aria-hidden="true" />
            {copy.languageToggle}
          </button>
          {theme && onThemeChange ? (
            <button
              type="button"
              className="auth-v21-header-link auth-v21-theme-toggle"
              aria-label={theme === "light" ? copy.themeToDark : copy.themeToLight}
              title={theme === "light" ? copy.themeToDark : copy.themeToLight}
              onClick={() => onThemeChange(theme === "light" ? "dark" : "light")}
            >
              {theme === "light"
                ? <Moon size={18} aria-hidden="true" />
                : <Sun size={18} aria-hidden="true" />}
            </button>
          ) : null}
        </nav>
      </header>

      <div className="auth-v21-body">
        <section className="auth-v21-hero" aria-hidden="true">
          <h2 className="auth-v21-hero-title">{heroTitle}</h2>
          <p className="auth-v21-hero-subtitle">{heroSubtitle}</p>
          <img
            className="auth-v21-hero-illustration"
            src={publicAssetUrl(illustration)}
            alt=""
            aria-hidden="true"
          />
        </section>
        <section className="auth-v21-card" aria-label={ariaLabel}>
          {children}
        </section>
      </div>

      <footer className="auth-v21-footer" aria-label={copy.footerLabel}>
        <span>© 2026 FlinkVPN</span>
        <nav className="auth-v21-footer-links">
          <a href="https://flinkvpn.com/#/site/info/about" target="_blank" rel="noreferrer">
            <CircleHelp size={15} aria-hidden="true" />
            {copy.help}
          </a>
          <a href="https://flinkvpn.com/#/site/info/terms" target="_blank" rel="noreferrer">
            {copy.terms}
          </a>
          <a href="https://flinkvpn.com/#/site/info/privacy" target="_blank" rel="noreferrer">
            {copy.privacy}
          </a>
          {AdsConsentPanel ? (
            <button type="button" onClick={openAdsSettings}>
              {copy.adsSettings}
            </button>
          ) : (
            <span aria-disabled="true">{copy.adsSettings}</span>
          )}
        </nav>
      </footer>

      {consentMounted && AdsConsentPanel ? (
        <AdsConsentPanel
          locale={locale}
          surface="site"
          openSignal={consentOpenSignal}
        />
      ) : null}
    </main>
  );
}

/** Three-step registration progress (填写信息 → 验证邮箱 → 完成). */
export function AuthV21Steps({
  steps,
  activeStep,
  ariaLabel
}: {
  steps: readonly string[];
  activeStep: number;
  ariaLabel: string;
}) {
  return (
    <ol className="auth-v21-steps" aria-label={ariaLabel}>
      {steps.map((label, index) => {
        const position = index + 1;
        const complete = activeStep > position;
        const current = activeStep === position;
        return (
          <li
            key={label}
            className={current ? "is-current" : complete ? "is-complete" : ""}
            aria-current={current ? "step" : undefined}
          >
            <span className="auth-v21-step-dot" aria-hidden="true">
              {complete ? "✓" : position}
            </span>
            <span className="auth-v21-step-label">{label}</span>
            {position < steps.length ? (
              <span className="auth-v21-step-line" aria-hidden="true" />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
