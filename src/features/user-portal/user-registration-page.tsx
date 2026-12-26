import { ArrowLeft, ArrowRight, Clock, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { portalAuthErrorMessage } from "./portal-auth-errors";
import { trackAdsSignUp } from "../ads-gtag";
import { readAdsUserDataConsent } from "../ads-attribution";
import { writeAdsConsentHandoff } from "../ads-consent-preference-panel";
import {
  isPortalWelcomeCoinsRegistration,
  PORTAL_REGISTRATION_SESSION_STORAGE_KEY,
  type PortalRegistrationEmailVerificationChallenge,
  type PortalRegistrationResult,
  type UserPortalClient
} from "./user-portal-client";
import { usePublicLocalePreference } from "./public-locale-switch";
import { AuthV21Shell, type AuthV21AdsConsentPanel } from "./auth-v21-shell";
import { broadcastPortalSessionChange, redeemReturnHash } from "./portal-browser-session";
import { portalRoutePath } from "./portal-entry";

type UserRegistrationPageProps = {
  portalClient: UserPortalClient;
  AdsConsentPanel?: AuthV21AdsConsentPanel;
};

// Registration-only progress indicator: kept in the registration chunk
// instead of the shared auth shell so it never rides the login bundle.
/** Three-step registration progress (填写信息 → 验证邮箱 → 完成). */
function AuthV21Steps({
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

type RegistrationStep = "account" | "verify" | "complete";

const PORTAL_REGISTRATION_LEGAL_AGREEMENT = {
  termsAccepted: true,
  privacyAccepted: true,
  termsVersion: "2026-07-02",
  privacyVersion: "2026-07-02"
} as const;

const registrationCopy = {
  en: {
    documentTitle: "FLINK User Center - Registration",
    language: "Language",
    pageAria: "User registration",
    brand: "GCC WebOS",
    support: "Need help? support@gccwebos.com",
    progressTitle: "Create your account",
    steps: ["Your details", "Verify email", "Done"],
    heroTitleA: "One account, ",
    heroTitleB: "easy to manage.",
    heroSubtitle: "Verify your email to choose a plan and manage your subscription.",
    successHeroTitleA: "Welcome to ",
    successHeroTitleB: "FlinkVPN",
    successHeroSubtitle: "Head to your user center and pick the plan that fits you.",
    stepLabel: (current: number) => `Step ${current} of 3`,
    accountTitle: "Create account",
    accountDescription: "",
    verifyTitle: "Verify your email",
    verifySentPrefix: "A code was sent to",
    verifyHelp: "Enter the 6-digit code. Check your spam folder if you do not see the email.",
    codeTimer: (remaining: string) => `Expires in ${remaining}`,
    resultTitle: "Registration complete",
    resultDescription: "Your GCC WebOS account is active.",
    legacyTrialDescription: "Your GCC WebOS account is active. You are on the Starter Trial plan.",
    loginLink: "Open user center",
    downloadLink: "Download app",
    trialHint: "Your free trial ends in 7 days. Upgrade anytime from your dashboard.",
    remainingDays: "7 days remaining",
    welcomeBonusDescription: (amount: number) => `Your new account receives ${amount} Bonus Coins for eligible packages.`,
    welcomeBonusPending: "Your welcome Coins are being added to the Wallet. The Wallet will show the available balance once crediting completes.",
    welcomeBonusAvailable: "Your welcome Coins are available in the Wallet and are used before purchased Coins when a package accepts them.",
    welcomeBonusExpires: "Bonus Coins expire",
    welcomeBonusBadge: "Welcome bonus",
    welcomeBonusName: (amount: number) => `${amount} Bonus Coins`,
    fields: {
      email: "Email address",
      emailPlaceholder: "Enter your email address",
      password: "Set password",
      passwordPlaceholder: "Enter a password",
      confirmPassword: "Confirm password",
      confirmPasswordPlaceholder: "Enter the password again",
      emailCode: "Verification code",
      emailCodePlaceholder: "6-digit code",
      honeypot: "Company name"
    },
    passwordRules: {
      label: "Password rules",
      length: "8 or more characters",
      uppercase: "One uppercase letter",
      number: "One number",
      symbol: "One symbol (!@#$...)"
    },
    legalPrefix: "I have read and agree to the",
    passwordHint: "At least 8 characters, with an uppercase letter, a number and a symbol",
    terms: "Terms of Service",
    legalJoin: "and",
    privacy: "Privacy Policy",
    accountSubmit: "Send email code",
    verifySubmit: "Complete registration",
    back: "Back to edit email",
    resendVerification: "Resend code",
    sendingVerification: "Sending code",
    verificationSent: "Email code sent.",
    legalRequired: "Please agree to the Terms of Service and Privacy Policy.",
    passwordRuleRequired: "Password must meet all requirements above.",
    passwordMismatch: "Passwords do not match.",
    verificationRequired: "Enter the email verification code first.",
    verificationSendError: "Email verification failed to send.",
    submitError: "Registration submission failed.",
    registrationDisabled: "Registration is temporarily paused. Please contact support to have an account created for you.",
    submitting: "Submitting",
    existingAccountPrefix: "Already have an account?",
    existingAccountAction: "Sign in now",
    planBadge: "Starter Trial",
    planName: "7-day trial"
  },
  zh: {
    documentTitle: "飞连用户中心 - 用户注册",
    language: "语言",
    pageAria: "用户注册",
    brand: "GCC WebOS",
    support: "需要帮助？support@gccwebos.com",
    progressTitle: "创建账户",
    steps: ["填写信息", "验证邮箱", "完成"],
    heroTitleA: "一个账户，",
    heroTitleB: "轻松管理。",
    heroSubtitle: "验证邮箱后，即可选购套餐、管理订阅。",
    successHeroTitleA: "欢迎加入 ",
    successHeroTitleB: "FlinkVPN",
    successHeroSubtitle: "前往用户中心，选择适合你的套餐。",
    stepLabel: (current: number) => `第 ${current} 步，共 3 步`,
    accountTitle: "创建账户",
    accountDescription: "",
    verifyTitle: "验证邮箱",
    verifySentPrefix: "验证码已发送至",
    verifyHelp: "请输入 6 位验证码。未收到时请检查垃圾邮件。",
    codeTimer: (remaining: string) => `有效期剩余 ${remaining}`,
    resultTitle: "注册成功",
    resultDescription: "你的 GCC WebOS 账户已激活。",
    legacyTrialDescription: "你的 GCC WebOS 账户已激活，当前为 Starter Trial 方案。",
    loginLink: "进入用户中心",
    downloadLink: "下载应用",
    trialHint: "免费试用将在 7 天后结束，可随时在用户面板内升级。",
    remainingDays: "7 天剩余",
    welcomeBonusDescription: (amount: number) => `新账户可获得 ${amount} 个赠送 Coins，用于支持赠送 Coins 的套餐。`,
    welcomeBonusPending: "欢迎赠送正在写入 Coins 钱包；入账完成后，可在钱包内查看可用余额。",
    welcomeBonusAvailable: "欢迎赠送已在 Coins 钱包可用；套餐允许时会优先使用赠送 Coins，再使用已购 Coins。",
    welcomeBonusExpires: "赠送 Coins 到期时间",
    welcomeBonusBadge: "欢迎赠送",
    welcomeBonusName: (amount: number) => `${amount} 个赠送 Coins`,
    fields: {
      email: "电子邮箱",
      emailPlaceholder: "请输入邮箱地址",
      password: "设置密码",
      passwordPlaceholder: "请输入密码",
      confirmPassword: "确认密码",
      confirmPasswordPlaceholder: "请再次输入密码",
      emailCode: "邮箱验证码",
      emailCodePlaceholder: "6 位验证码",
      honeypot: "公司名称"
    },
    passwordRules: {
      label: "密码规则",
      length: "至少 8 位字符",
      uppercase: "包含一个大写字母",
      number: "包含一个数字",
      symbol: "包含一个符号（!@#$...）"
    },
    legalPrefix: "我已阅读并同意",
    passwordHint: "至少 8 位，包含大写字母、数字和符号",
    terms: "服务条款",
    legalJoin: "和",
    privacy: "隐私政策",
    accountSubmit: "发送邮箱验证码",
    verifySubmit: "完成注册",
    back: "返回修改邮箱",
    resendVerification: "重新发送",
    sendingVerification: "发送中",
    verificationSent: "邮箱验证码已发送。",
    legalRequired: "请先同意服务条款和隐私政策。",
    passwordRuleRequired: "密码必须满足上方全部要求。",
    passwordMismatch: "两次输入的密码不一致。",
    verificationRequired: "请先填写邮箱验证码。",
    verificationSendError: "邮箱验证码发送失败。",
    submitError: "注册提交失败。",
    registrationDisabled: "注册暂时暂停，请联系支持由管理员为您开通账户。",
    submitting: "提交中",
    existingAccountPrefix: "已有账户？",
    existingAccountAction: "立即登录",
    planBadge: "Starter Trial",
    planName: "7 天试用"
  }
} as const;

function redirectToPortal() {
  window.history.pushState(null, "", portalRoutePath("login") + redeemReturnHash());
  const event = typeof PopStateEvent === "function"
    ? new PopStateEvent("popstate")
    : new Event("popstate");
  window.dispatchEvent(event);
}

function persistRegistrationSession(result: PortalRegistrationResult) {
  window.sessionStorage.setItem(
    PORTAL_REGISTRATION_SESSION_STORAGE_KEY,
    JSON.stringify(result.session)
  );
}

function passwordState(password: string) {
  return {
    length: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password)
  };
}

function isPasswordReady(rules: ReturnType<typeof passwordState>) {
  return rules.length && rules.uppercase && rules.number && rules.symbol;
}

function formatCountdown(seconds: number) {
  const safeSeconds = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const remainder = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function splitOtpDigits(value: string) {
  return Array.from({ length: 6 }, (_, index) => value[index] ?? "");
}

function formatWelcomeBonusExpiry(value: string, locale: "zh" | "en") {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

export function UserRegistrationPage({ portalClient, AdsConsentPanel }: UserRegistrationPageProps) {
  const { locale, setLocale } = usePublicLocalePreference();
  const copy = registrationCopy[locale];
  const [step, setStep] = useState<RegistrationStep>("account");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [legalAccepted, setLegalAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [emailVerification, setEmailVerification] = useState<PortalRegistrationEmailVerificationChallenge | null>(null);
  const [emailVerificationCode, setEmailVerificationCode] = useState("");
  const [verificationPending, setVerificationPending] = useState(false);
  const [verificationExpiresAtMs, setVerificationExpiresAtMs] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PortalRegistrationResult | null>(null);
  const normalizedPassword = password.trim();
  const normalizedConfirmPassword = confirmPassword.trim();
  const rules = useMemo(() => passwordState(normalizedPassword), [normalizedPassword]);
  const passwordReady = isPasswordReady(rules);
  const otpDigits = useMemo(() => splitOtpDigits(emailVerificationCode), [emailVerificationCode]);
  const activeOtpIndex = Math.min(emailVerificationCode.length, 5);
  const countdownLabel = formatCountdown(remainingSeconds);

  useEffect(() => {
    document.title = copy.documentTitle;
  }, [copy.documentTitle]);

  useEffect(() => {
    if (!verificationExpiresAtMs) return undefined;
    const expiresAtMs = verificationExpiresAtMs;
    function refreshRemaining() {
      setRemainingSeconds(Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000)));
    }
    refreshRemaining();
    const intervalId = window.setInterval(refreshRemaining, 1000);
    return () => window.clearInterval(intervalId);
  }, [verificationExpiresAtMs]);

  async function requestEmailVerification() {
    setVerificationPending(true);
    setError(null);
    try {
      if (honeypot.trim()) {
        throw new Error(copy.verificationSendError);
      }
      const nextVerification = await portalClient.requestRegistrationEmailVerification({
        email,
        password: normalizedPassword
      });
      setEmailVerification(nextVerification);
      setVerificationExpiresAtMs(Date.now() + nextVerification.expiresInSeconds * 1000);
      setEmailVerificationCode("");
      setStep("verify");
    } catch (caughtError) {
      setError(caughtError instanceof Error && caughtError.message === "registration_disabled" ? copy.registrationDisabled : portalAuthErrorMessage(caughtError, locale, copy.verificationSendError, "register"));
    } finally {
      setVerificationPending(false);
    }
  }

  async function continueFromAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!legalAccepted) {
      setError(copy.legalRequired);
      return;
    }
    if (!passwordReady) {
      setError(copy.passwordRuleRequired);
      return;
    }
    if (normalizedPassword !== normalizedConfirmPassword) {
      setError(copy.passwordMismatch);
      return;
    }
    await requestEmailVerification();
  }

  async function submitRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!emailVerification || !emailVerificationCode.trim()) {
      setError(copy.verificationRequired);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const nextResult = await portalClient.registerTrialAccount({
        email,
        password: normalizedPassword,
        legalAgreement: PORTAL_REGISTRATION_LEGAL_AGREEMENT,
        emailVerification: {
          verificationRef: emailVerification.verificationRef,
          code: emailVerificationCode
        }
      });
      if (nextResult.session.transport !== "cookie") persistRegistrationSession(nextResult);
      const siteConsent = readAdsUserDataConsent();
      if (siteConsent !== "unknown") writeAdsConsentHandoff(siteConsent);
      setResult(nextResult);
      setStep("complete");
      const claimHash = redeemReturnHash();
      if (nextResult.session.transport === "cookie") broadcastPortalSessionChange();
      if (claimHash) {
        // This standalone registration entry does not listen for popstate.
        // Reload the portal so its normal session restore can resume the claim.
        // Full-page navigation waits for the signup conversion ping
        // to be delivered (bounded by trackAdsSignUp's timeout) so
        // the redirect cannot cut the Ads signal off.
        trackAdsSignUp(() => {
          window.location.replace(portalRoutePath("login") + claimHash);
        });
      } else if (nextResult.session.transport === "cookie") {
        trackAdsSignUp(() => {
          window.location.assign(portalRoutePath("login"));
        });
      } else {
        // pushState navigation does not unload the page, so the
        // signal cannot be cut off; navigate immediately.
        trackAdsSignUp();
        redirectToPortal();
      }
    } catch (caughtError) {
      setError(caughtError instanceof Error && caughtError.message === "registration_disabled" ? copy.registrationDisabled : portalAuthErrorMessage(caughtError, locale, copy.submitError, "register"));
    } finally {
      setPending(false);
    }
  }

  function renderStepShell(children: ReactNode) {
    const complete = Boolean(result);
    return (
      <AuthV21Shell
        locale={locale}
        onLocaleChange={setLocale}
        variant={complete ? "shield" : "envelope"}
        heroTitle={complete
          ? <>{copy.successHeroTitleA}<span className="auth-v21-accent">{copy.successHeroTitleB}</span></>
          : <>{copy.heroTitleA}<span className="auth-v21-accent">{copy.heroTitleB}</span></>}
        heroSubtitle={complete ? copy.successHeroSubtitle : copy.heroSubtitle}
        ariaLabel={copy.pageAria}
        AdsConsentPanel={AdsConsentPanel}
        autoShowAdsConsent
      >
        {redeemReturnHash() ? (
          <p className="portal-giftcard-claim__register-note" role="status">
            {locale === "zh"
              ? "你正在领取礼品卡：注册完成后将自动回到领取页，礼品卡码会保留。"
              : "You are claiming a gift card: after registering you will return to the claim page automatically, with your code kept."}
          </p>
        ) : null}
        {children}
      </AuthV21Shell>
    );
  }

  if (result) {
    const welcomeBonus = isPortalWelcomeCoinsRegistration(result)
      ? result.welcomeBonus
      : null;
    return renderStepShell(
      <div className="portal-registration-success">
        <AuthV21Steps steps={copy.steps} activeStep={3} ariaLabel={copy.stepLabel(3)} />
        <div className="auth-v21-success-badge" aria-hidden="true">
          <span>✓</span>
        </div>
        <h1>{copy.resultTitle}</h1>
        <p>{welcomeBonus
          ? copy.welcomeBonusDescription(welcomeBonus.amountUnits)
          : copy.legacyTrialDescription}</p>
        <div className="portal-registration-success-actions">
          <a className="portal-auth-submit portal-registration-login-link" href={portalRoutePath("login") + redeemReturnHash()}>
            {copy.loginLink}
            <ArrowRight size={18} aria-hidden="true" />
          </a>
          <a className="portal-registration-secondary-link" href="#/site/download">
            {copy.downloadLink}
          </a>
        </div>
        <p className="portal-registration-trial-hint">
          {welcomeBonus
            ? welcomeBonus.status === "pending"
              ? copy.welcomeBonusPending
              : copy.welcomeBonusAvailable
            : copy.trialHint}
        </p>
        <div className="portal-registration-success-pills" aria-label={copy.resultTitle}>
          {welcomeBonus ? (
            <>
              <span>{copy.welcomeBonusBadge}</span>
              <span>{copy.welcomeBonusName(welcomeBonus.amountUnits)}</span>
              <span>{welcomeBonus.status === "pending"
                ? locale === "zh" ? "入账中" : "Pending"
                : locale === "zh" ? "可用" : "Available"}</span>
            </>
          ) : (
            <>
              <span>{copy.planBadge}</span>
              <span>{copy.planName}</span>
              <span>{copy.remainingDays}</span>
            </>
          )}
        </div>
        {welcomeBonus ? (
          <p className="portal-registration-trial-hint">
            {copy.welcomeBonusExpires}{" "}
            <time dateTime={welcomeBonus.expiresAt}>
              {formatWelcomeBonusExpiry(welcomeBonus.expiresAt, locale)}
            </time>
          </p>
        ) : null}
      </div>
    );
  }

  if (step === "verify") {
    return renderStepShell(
      <form className="portal-registration-content portal-registration-verify-step" onSubmit={submitRegistration}>
        <h1>{copy.verifyTitle}</h1>
        <AuthV21Steps steps={copy.steps} activeStep={2} ariaLabel={copy.stepLabel(2)} />
        <p className="portal-registration-verify-copy">
          {copy.verifySentPrefix}{" "}
          <strong>{email}</strong>
        </p>
        <p className="portal-registration-email-help">{copy.verifyHelp}</p>
        <div className="portal-registration-otp-field">
          <div className="portal-registration-otp-control">
            <input
              id="portal-registration-email-code"
              className="portal-registration-otp-input"
              value={emailVerificationCode}
              onChange={(event) => setEmailVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              onPaste={(event) => {
                const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
                if (pasted) {
                  event.preventDefault();
                  setEmailVerificationCode(pasted);
                }
              }}
              aria-label={copy.fields.emailCode}
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={6}
              required
            />
            <div className="portal-registration-otp-slots" aria-hidden="true">
              {otpDigits.map((digit, index) => (
                <span
                  key={index}
                  className={[
                    digit ? "is-filled" : "",
                    index === activeOtpIndex ? "is-active" : ""
                  ].filter(Boolean).join(" ")}
                >
                  {digit}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="portal-registration-timer-row">
          <p className="portal-registration-timer">
            <Clock size={15} aria-hidden="true" />
            {copy.codeTimer(countdownLabel)}
          </p>
          <span className="portal-registration-resend-row">
            <button
              type="button"
              disabled={verificationPending}
              onClick={requestEmailVerification}
            >
              {verificationPending ? copy.sendingVerification : copy.resendVerification}
            </button>
          </span>
        </div>
        {error ? <p className="portal-inline-error" role="alert">{error}</p> : null}
        <button
          className="portal-auth-submit"
          type="submit"
          disabled={pending || emailVerificationCode.trim().length < 6}
        >
          {pending ? copy.submitting : copy.verifySubmit}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
        <p className="auth-v21-back-row">
          <button
            type="button"
            className="auth-v21-back-link"
            onClick={() => {
              setStep("account");
              setEmailVerificationCode("");
              setError(null);
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {copy.back}
          </button>
        </p>
      </form>
    );
  }

  return renderStepShell(
    <form className="portal-registration-content portal-registration-account-step" onSubmit={continueFromAccount}>
      <h1>{copy.accountTitle}</h1>
      <AuthV21Steps steps={copy.steps} activeStep={1} ariaLabel={copy.stepLabel(1)} />
      <div className="portal-registration-field">
        <label htmlFor="portal-registration-email">{copy.fields.email}</label>
        <div className="auth-v21-field">
          <span className="auth-v21-field-icon" aria-hidden="true"><Mail size={18} /></span>
          <input
            id="portal-registration-email"
            type="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setEmailVerification(null);
              setEmailVerificationCode("");
              setVerificationExpiresAtMs(null);
              setRemainingSeconds(0);
            }}
            placeholder={copy.fields.emailPlaceholder}
            autoComplete="email"
            required
          />
        </div>
      </div>
      <div className="portal-registration-field">
        <label htmlFor="portal-registration-password">{copy.fields.password}</label>
        <div className="auth-v21-field portal-login-password-field">
          <span className="auth-v21-field-icon" aria-hidden="true"><Lock size={17} /></span>
          <input
            id="portal-registration-password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={copy.fields.passwordPlaceholder}
            autoComplete="new-password"
            required
          />
          <button
            type="button"
            className="auth-v21-eye"
            aria-label={showPassword
              ? locale === "zh" ? "隐藏密码" : "Hide password"
              : locale === "zh" ? "显示密码" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            {showPassword ? <Eye size={19} aria-hidden="true" /> : <EyeOff size={19} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <p className="auth-v21-password-hint">
        <span className={passwordReady ? "is-valid" : ""}>{copy.passwordHint}</span>
      </p>
      <div className="portal-registration-field">
        <label htmlFor="portal-registration-confirm-password">{copy.fields.confirmPassword}</label>
        <div className="auth-v21-field portal-login-password-field">
          <span className="auth-v21-field-icon" aria-hidden="true"><Lock size={17} /></span>
          <input
            id="portal-registration-confirm-password"
            type={showConfirmPassword ? "text" : "password"}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder={copy.fields.confirmPasswordPlaceholder}
            autoComplete="new-password"
            required
          />
          <button
            type="button"
            className="auth-v21-eye"
            aria-label={showConfirmPassword
              ? locale === "zh" ? "隐藏确认密码" : "Hide confirm password"
              : locale === "zh" ? "显示确认密码" : "Show confirm password"}
            aria-pressed={showConfirmPassword}
            onClick={() => setShowConfirmPassword((visible) => !visible)}
          >
            {showConfirmPassword ? <Eye size={19} aria-hidden="true" /> : <EyeOff size={19} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <label className="portal-registration-checkbox">
        <input
          type="checkbox"
          checked={legalAccepted}
          onChange={(event) => setLegalAccepted(event.target.checked)}
        />
        <span>
          {copy.legalPrefix}{" "}
          <a href="https://flinkvpn.com/terms" target="_blank" rel="noreferrer">
            {locale === "zh" ? `《${copy.terms}》` : copy.terms}
          </a>
          {" "}{copy.legalJoin}{" "}
          <a href="https://flinkvpn.com/privacy" target="_blank" rel="noreferrer">
            {locale === "zh" ? `《${copy.privacy}》` : copy.privacy}
          </a>
        </span>
      </label>
      {error ? <p className="portal-inline-error" role="alert">{error}</p> : null}
      <button
        className="portal-auth-submit"
        type="submit"
        disabled={verificationPending || !email.trim() || !password.trim() || !confirmPassword.trim()}
      >
        {verificationPending ? copy.sendingVerification : copy.accountSubmit}
        <ArrowRight size={18} aria-hidden="true" />
      </button>
      <label className="portal-honeypot" htmlFor="portal-registration-company">{copy.fields.honeypot}</label>
      <input
        id="portal-registration-company"
        name="portal-registration-company"
        className="portal-honeypot"
        value={honeypot}
        onChange={(event) => setHoneypot(event.target.value)}
        tabIndex={-1}
        autoComplete="off"
      />
      <p className="portal-registration-signin">
        {copy.existingAccountPrefix} <a href={portalRoutePath("login") + redeemReturnHash()}>{copy.existingAccountAction}</a>
      </p>
    </form>
  );
}
