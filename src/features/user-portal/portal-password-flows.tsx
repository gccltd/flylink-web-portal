import { useEffect, useRef, useState, type FormEvent } from "react";
import { Eye } from "lucide-react";
import { portalAuthErrorMessage } from "./portal-auth-errors";

export type PortalPasswordLocale = "zh" | "en";

function text(locale: PortalPasswordLocale, zh: string, en: string) {
  return locale === "en" ? en : zh;
}

// eslint-disable-next-line react-refresh/only-export-components -- shared password rule, tested directly
export function isPortalPasswordReady(password: string): boolean {
  return password.length >= 8
    && /[A-Z]/.test(password)
    && /\d/.test(password)
    && /[^A-Za-z0-9]/.test(password);
}

const PASSWORD_RULE = {
  zh: "新密码至少 8 位，包含大写字母、数字和符号。",
  en: "New password: at least 8 characters with an uppercase letter, a number, and a symbol.",
};

// Forgot-chain error presentation lives in this lazy chunk (not the
// entry bundle): the shared send/verify quota, latest-code hints and
// password-history wording are only needed on this form.
function forgotErrorText(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return `${error.name} ${typeof code === "string" ? code : ""} ${error.message}`.toLowerCase();
  }
  return String(error ?? "").toLowerCase();
}

// eslint-disable-next-line react-refresh/only-export-components -- tested directly
export function isPortalForgotLimitError(error: unknown): boolean {
  const t = forgotErrorText(error);
  return /limitexceeded|toomany(failedattempts|requests)|attempt limit exceeded|操作次数过多|share one attempt limit/.test(t)
    || t.includes("password attempts exceeded")
    || t.includes("too many failed attempts");
}

const FORGOT_CODE_MISMATCH = {
  zh: "验证码不正确，请使用最新一封邮件里的验证码核对后重试；输错也会占用次数，请勿连续点击。",
  en: "The verification code is incorrect. Use the code from the latest email and check it before retrying; wrong entries also use up attempts, so please do not keep clicking.",
};

// eslint-disable-next-line react-refresh/only-export-components -- tested directly
export function portalForgotErrorMessage(
  error: unknown,
  locale: PortalPasswordLocale,
  fallback: string,
): string {
  const t = forgotErrorText(error);
  if (isPortalForgotLimitError(error)) {
    return text(locale,
      "操作次数过多：发送验证码和验证验证码共用次数限额，可能需要等待约 1 小时后再试。等待期间请勿连续点击；重置成功前，旧密码仍可登录。",
      "Too many attempts: sending and verifying codes share one attempt limit, so you may need to wait about 1 hour before trying again. Please do not keep clicking while you wait; your old password still works until the reset succeeds.");
  }
  // Anti-enumeration: unregistered/unconfirmed must look exactly
  // like a wrong code (HTTP layer also swallows/strips these).
  if (t.includes("usernotfound") || t.includes("usernotconfirmed")
    || t.includes("user does not exist") || t.includes("user is not confirmed")
    || t.includes("codemismatch") || t.includes("invalid verification code")) {
    return FORGOT_CODE_MISMATCH[locale];
  }
  if (t.includes("expiredcode") || t.includes("code has expired") || t.includes("expired code")) {
    return text(locale,
      "验证码已过期，请重新发送，并使用最新一封邮件里的验证码。",
      "The verification code has expired. Request a new one and use the code from the latest email.");
  }
  if (t.includes("used recently") || t.includes("previously used")
    || t.includes("passwordhistory") || t.includes("最近使用过的密码")) {
    return text(locale,
      "新密码不能与最近使用过的密码相同，请换一个新密码。",
      "The new password cannot be one you used recently. Choose a different password.");
  }
  return portalAuthErrorMessage(error, locale, fallback, "forgot");
}

// Anti-misclick guard for the forgot-password chain. Cognito counts
// ForgotPassword + ConfirmForgotPassword against one shared
// per-account quota, so a few impatient clicks can exhaust it for
// about an hour. After a successful send the resend button cools
// down for 60s; after an attempt-limit refusal both sending and
// submitting pause locally for 15 minutes. Only the email identifier
// and timestamps persist (so a refresh keeps the countdown) -- never
// the code or any password.
export const PORTAL_FORGOT_RESEND_COOLDOWN_MS = 60_000;
export const PORTAL_FORGOT_LIMIT_PAUSE_MS = 15 * 60_000;
const FORGOT_SEND_FAILURE_COOLDOWN_MS = 10_000;
const FORGOT_GUARD_STORAGE_KEY = "portal-forgot-password-guard-v1";
const FORGOT_CODE_FRESH_MS = 60 * 60_000;

interface ForgotGuardEntry {
  lastSentAt?: number;
  cooldownUntil?: number;
  blockedUntil?: number;
}
type ForgotGuardStore = Record<string, ForgotGuardEntry>;

function normalizeGuardEmail(email: string): string {
  return email.trim().toLowerCase();
}

function readForgotGuard(): ForgotGuardStore {
  try {
    const raw = localStorage.getItem(FORGOT_GUARD_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const now = Date.now();
    const store: ForgotGuardStore = {};
    for (const [email, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const entry = value as ForgotGuardEntry;
      const clean: ForgotGuardEntry = {};
      // Clamp remaining durations: a tampered/far-future timestamp
      // can never lock the form beyond the intended pause.
      const clamp = (ts: unknown, maxMs: number) => (
        typeof ts === "number" && Number.isFinite(ts)
          ? Math.min(ts, now + maxMs)
          : undefined
      );
      clean.lastSentAt = clamp(entry.lastSentAt, 0);
      clean.cooldownUntil = clamp(entry.cooldownUntil, PORTAL_FORGOT_RESEND_COOLDOWN_MS);
      clean.blockedUntil = clamp(entry.blockedUntil, PORTAL_FORGOT_LIMIT_PAUSE_MS);
      for (const key of ["lastSentAt", "cooldownUntil", "blockedUntil"] as const) {
        if (clean[key] === undefined) delete clean[key];
      }
      // Drop entries that can no longer affect the UI.
      const fresh = (clean.blockedUntil ?? 0) > now
        || (clean.cooldownUntil ?? 0) > now
        || (clean.lastSentAt ?? 0) > now - FORGOT_CODE_FRESH_MS;
      if (fresh) store[email] = clean;
    }
    return store;
  } catch {
    return {};
  }
}

function writeForgotGuard(store: ForgotGuardStore): void {
  try {
    // Evict expired entries first, then the ones expiring soonest.
    const now = Date.now();
    const entries = Object.entries(store)
      .filter(([, e]) => (e.blockedUntil ?? 0) > now
        || (e.cooldownUntil ?? 0) > now
        || (e.lastSentAt ?? 0) > now - FORGOT_CODE_FRESH_MS)
      .sort((a, b) => Math.max(b[1].blockedUntil ?? 0, b[1].cooldownUntil ?? 0, b[1].lastSentAt ?? 0)
        - Math.max(a[1].blockedUntil ?? 0, a[1].cooldownUntil ?? 0, a[1].lastSentAt ?? 0))
      .slice(0, 10);
    if (entries.length === 0) localStorage.removeItem(FORGOT_GUARD_STORAGE_KEY);
    else localStorage.setItem(FORGOT_GUARD_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* storage unavailable: countdowns still work in memory */ }
}

function formatCountdown(ms: number, locale: PortalPasswordLocale): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return text(locale, `${seconds} 秒`, `${seconds}s`);
  return text(locale, `${minutes} 分 ${seconds} 秒`, `${minutes}m ${seconds}s`);
}

export function PortalForgotPasswordForm({
  locale,
  initialEmail,
  onRequestCode,
  onConfirmReset,
  onBackToLogin,
}: {
  locale: PortalPasswordLocale;
  initialEmail: string;
  onRequestCode: (email: string) => Promise<void>;
  onConfirmReset: (input: { email: string; code: string; newPassword: string }) => Promise<void>;
  onBackToLogin: () => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [guard, setGuard] = useState<ForgotGuardStore>(() => readForgotGuard());
  const [now, setNow] = useState(() => Date.now());
  const pendingRef = useRef(false);

  const guardEmail = normalizeGuardEmail(email);
  const entry = guardEmail ? guard[guardEmail] : undefined;
  const cooldownMs = Math.max(0, (entry?.cooldownUntil ?? 0) - now);
  const blockedMs = Math.max(0, (entry?.blockedUntil ?? 0) - now);
  const codeSent = Boolean(entry?.lastSentAt && entry.lastSentAt > now - FORGOT_CODE_FRESH_MS);

  // Write back the pruned/clamped guard once, and stay in sync with
  // other tabs (a send/pause in another tab applies here too).
  useEffect(() => {
    writeForgotGuard(readForgotGuard());
    const onStorage = (event: StorageEvent) => {
      if (event.key === FORGOT_GUARD_STORAGE_KEY || event.key === null) {
        setGuard(readForgotGuard());
        setNow(Date.now());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Tick once a second only while a countdown is on screen. The
  // ticking numbers are aria-hidden; screen readers get static text.
  useEffect(() => {
    if (cooldownMs <= 0 && blockedMs <= 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [cooldownMs > 0, blockedMs > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  function updateGuard(emailKey: string, patch: ForgotGuardEntry | null) {
    setGuard((previous) => {
      const next = { ...previous };
      if (patch === null) delete next[emailKey];
      else next[emailKey] = { ...next[emailKey], ...patch };
      writeForgotGuard(next);
      return next;
    });
    setNow(Date.now());
  }

  function startLimitPause(emailKey: string) {
    updateGuard(emailKey, { blockedUntil: Date.now() + PORTAL_FORGOT_LIMIT_PAUSE_MS });
  }

  // Re-read storage right before acting so another tab's cooldown /
  // pause cannot be bypassed from a stale in-memory copy.
  function freshEntry(emailKey: string): ForgotGuardEntry | undefined {
    const fresh = readForgotGuard();
    setGuard(fresh);
    setNow(Date.now());
    return fresh[emailKey];
  }

  async function requestCode() {
    const target = email.trim();
    const key = normalizeGuardEmail(target);
    if (pendingRef.current || !key) return;
    const fresh = freshEntry(key);
    const freshNow = Date.now();
    if ((fresh?.cooldownUntil ?? 0) > freshNow || (fresh?.blockedUntil ?? 0) > freshNow) return;
    pendingRef.current = true;
    setError(""); setNotice(""); setPending(true);
    try {
      await onRequestCode(target);
      const sentAt = Date.now();
      updateGuard(key, {
        lastSentAt: sentAt,
        cooldownUntil: sentAt + PORTAL_FORGOT_RESEND_COOLDOWN_MS,
      });
      setNotice(text(locale,
        "如果该邮箱已注册，验证码已发送到邮箱，请查收（包括垃圾邮件）。请使用最新一封邮件里的验证码，旧验证码可能失效。发送和验证次数有限，请勿连续点击。",
        "If this email is registered, a code has been sent. Check your inbox and spam folder. Use the code from the latest email; older codes may no longer work. Sending and verifying share a limited number of attempts, so please do not keep clicking."));
    } catch (err) {
      if (isPortalForgotLimitError(err)) {
        startLimitPause(key);
      } else {
        // Short cooldown after a failed send too, so error retries
        // cannot hammer the shared quota either.
        updateGuard(key, { cooldownUntil: Date.now() + FORGOT_SEND_FAILURE_COOLDOWN_MS });
      }
      setError(portalForgotErrorMessage(err, locale, text(locale, "验证码发送失败，请稍后重试。", "Could not send the code. Try again later.")));
    } finally { pendingRef.current = false; setPending(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pendingRef.current) return;
    if (guardEmail && (freshEntry(guardEmail)?.blockedUntil ?? 0) > Date.now()) return;
    setError(""); setNotice("");
    if (!isPortalPasswordReady(newPassword)) {
      setError(PASSWORD_RULE[locale]); return;
    }
    if (newPassword !== confirmPassword) {
      setError(text(locale, "两次输入的新密码不一致。", "The new passwords do not match.")); return;
    }
    pendingRef.current = true;
    setPending(true);
    try {
      await onConfirmReset({ email: email.trim(), code: code.trim(), newPassword });
      setNewPassword(""); setConfirmPassword(""); setCode("");
      if (guardEmail) updateGuard(guardEmail, null);
      setNotice(text(locale, "密码已重置，请用新密码登录。", "Password reset. Sign in with your new password."));
    } catch (err) {
      // Inputs stay filled on failure so the user can fix one field
      // without retyping (and without spending another send).
      if (isPortalForgotLimitError(err) && guardEmail) startLimitPause(guardEmail);
      setError(portalForgotErrorMessage(err, locale, text(locale, "密码重置失败，请稍后重试。", "Password reset failed. Try again later.")));
    } finally { pendingRef.current = false; setPending(false); }
  }

  // Visible label ticks; the accessible name stays static so screen
  // readers are not read a new number every second.
  const sendVisibleLabel = blockedMs > 0
    ? text(locale, `请等待 ${formatCountdown(blockedMs, locale)}后再发送`, `Wait ${formatCountdown(blockedMs, locale)} before sending again`)
    : cooldownMs > 0
      ? text(locale, `重新发送验证码（${formatCountdown(cooldownMs, locale)}）`, `Resend code (${formatCountdown(cooldownMs, locale)})`)
      : codeSent
        ? text(locale, "重新发送验证码", "Resend code")
        : text(locale, "发送邮箱验证码", "Send email code");
  const sendAccessibleLabel = blockedMs > 0
    ? text(locale, "发送已暂停，请等待后再发送", "Sending is paused; please wait before sending again")
    : cooldownMs > 0
      ? text(locale, "重新发送验证码（冷却中）", "Resend code (cooling down)")
      : sendVisibleLabel;
  const submitVisibleLabel = pending
    ? text(locale, "处理中...", "Working...")
    : blockedMs > 0
      ? text(locale, `重置密码（请等待 ${formatCountdown(blockedMs, locale)}）`, `Reset password (wait ${formatCountdown(blockedMs, locale)})`)
      : text(locale, "重置密码", "Reset password");
  const submitAccessibleLabel = blockedMs > 0 && !pending
    ? text(locale, "重置密码（已暂停，请等待）", "Reset password (paused; please wait)")
    : submitVisibleLabel;

  return (
    <form className="portal-login-form" onSubmit={submit}>
      <label htmlFor="portal-reset-email">{text(locale, "邮箱", "Email")}</label>
      <input id="portal-reset-email" type="email" value={email}
        onChange={(e) => setEmail(e.target.value)} autoComplete="username"
        aria-describedby="portal-reset-email-hint"
        placeholder={text(locale, "请输入注册邮箱", "Enter your account email")} required />
      <small id="portal-reset-email-hint" className="portal-field-hint">
        {text(locale,
          "验证码会发送到注册邮箱；为保护账号，未注册的邮箱也会显示相同的发送提示。",
          "The code is sent to the account email. To protect accounts, unregistered emails see the same sending notice.")}
      </small>
      <button className="portal-login-secondary" type="button"
        disabled={pending || !email.trim() || cooldownMs > 0 || blockedMs > 0}
        aria-label={sendAccessibleLabel}
        title={text(locale,
          "发送后 60 秒内不能重复发送，避免占用有限的发送与验证次数。",
          "After sending, resend is paused for 60 seconds to protect the limited sending and verifying attempts.")}
        onClick={() => void requestCode()}>
        <span aria-hidden="true">{sendVisibleLabel}</span>
      </button>
      <small className="portal-field-hint">
        {text(locale,
          "为避免占用有限的发送与验证次数，发送后 60 秒内不能重复发送。",
          "To protect the limited sending and verifying attempts, resend is paused for 60 seconds after each send.")}
      </small>
      <label htmlFor="portal-reset-code">{text(locale, "邮箱验证码", "Email code")}</label>
      <input id="portal-reset-code" value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
        inputMode="numeric" autoComplete="one-time-code" placeholder="000000"
        aria-describedby="portal-reset-code-hint" required />
      <small id="portal-reset-code-hint" className="portal-field-hint">
        {text(locale,
          "请使用最新一封邮件里的验证码，1 小时内有效；发送和验证共用次数限额，请勿连续点击。",
          "Use the code from the latest email; it is valid for 1 hour. Sending and verifying share one attempt limit, so please do not keep clicking.")}
      </small>
      <label htmlFor="portal-reset-new-password">{text(locale, "新密码", "New password")}</label>
      <input id="portal-reset-new-password" type="password" value={newPassword}
        onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password"
        aria-describedby="portal-reset-password-hint" required />
      <small id="portal-reset-password-hint" className="portal-field-hint">{PASSWORD_RULE[locale]}</small>
      <label htmlFor="portal-reset-confirm-password">{text(locale, "确认新密码", "Confirm new password")}</label>
      <input id="portal-reset-confirm-password" type="password" value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" required />
      {blockedMs > 0 ? (
        // Plain (non-live) notice: the error alert announces the
        // limit once; this line only shows the ticking countdown
        // visually, with static text for screen readers.
        <div className="alert portal-login-notice">
          <span aria-hidden="true">
            {text(locale,
              `本地已暂停发送和提交，还剩 ${formatCountdown(blockedMs, locale)}。可能需要等待约 1 小时限额才恢复；等待期间旧密码仍可登录，请勿连续点击。`,
              `Sending and submitting are paused on this device for ${formatCountdown(blockedMs, locale)} more. The limit may take about 1 hour to recover; your old password still works meanwhile, so please do not keep clicking.`)}
          </span>
          <span className="sr-only">
            {text(locale,
              "本地已暂停发送和提交约 15 分钟；可能需要等待约 1 小时限额才恢复，等待期间旧密码仍可登录。",
              "Sending and submitting are paused on this device for about 15 minutes; the limit may take about 1 hour to recover, and your old password still works meanwhile.")}
          </span>
        </div>
      ) : null}
      {notice ? <div className="alert portal-login-notice" role="status">{notice}</div> : null}
      {error ? <div className="alert alert-error portal-login-error" role="alert">{error}</div> : null}
      <button className="portal-login-submit" type="submit" disabled={pending || blockedMs > 0}
        aria-label={submitAccessibleLabel}>
        <span aria-hidden="true">{submitVisibleLabel}</span>
      </button>
      <button className="portal-login-link-button" type="button" disabled={pending} onClick={onBackToLogin}>
        {text(locale, "返回登录", "Back to sign in")}
      </button>
    </form>
  );
}

export function PortalChangePasswordForm({
  locale,
  onChangePassword,
}: {
  locale: PortalPasswordLocale;
  onChangePassword: (input: { currentPassword: string; newPassword: string }) => Promise<void>;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(""); setNotice("");
    if (!isPortalPasswordReady(newPassword)) { setError(PASSWORD_RULE[locale]); return; }
    if (newPassword !== confirmPassword) {
      setError(text(locale, "两次输入的新密码不一致。", "The new passwords do not match.")); return;
    }
    if (newPassword === currentPassword) {
      setError(text(locale, "新密码不能与当前密码相同。", "New password must differ from the current password.")); return;
    }
    setPending(true);
    try {
      await onChangePassword({ currentPassword, newPassword });
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
      setNotice(text(locale, "密码已修改。", "Password changed."));
    } catch (err) {
      setError(portalAuthErrorMessage(err, locale, text(locale, "修改密码失败，请稍后重试。", "Could not change password. Try again later."), "changePassword"));
    } finally { setPending(false); }
  }

  return (
    <form className="portal-login-form portal-change-password-form" onSubmit={submit}>
      <label htmlFor="portal-current-password">{text(locale, "当前密码", "Current password")}</label>
      <div className="portal-login-password-field">
        <input id="portal-current-password" type={showCurrentPassword ? "text" : "password"} value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" required />
        <button
          type="button"
          aria-label={showCurrentPassword
            ? text(locale, "隐藏当前密码", "Hide current password")
            : text(locale, "显示当前密码", "Show current password")}
          aria-pressed={showCurrentPassword}
          onClick={() => setShowCurrentPassword((visible) => !visible)}
        >
          <Eye aria-hidden="true" />
        </button>
      </div>
      <label htmlFor="portal-change-new-password">{text(locale, "新密码", "New password")}</label>
      <div className="portal-login-password-field">
        <input id="portal-change-new-password" type={showNewPassword ? "text" : "password"} value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" required />
        <button
          type="button"
          aria-label={showNewPassword
            ? text(locale, "隐藏新密码", "Hide new password")
            : text(locale, "显示新密码", "Show new password")}
          aria-pressed={showNewPassword}
          onClick={() => setShowNewPassword((visible) => !visible)}
        >
          <Eye aria-hidden="true" />
        </button>
      </div>
      <small>{PASSWORD_RULE[locale]}</small>
      <label htmlFor="portal-change-confirm-password">{text(locale, "确认新密码", "Confirm new password")}</label>
      <div className="portal-login-password-field">
        <input id="portal-change-confirm-password" type={showConfirmPassword ? "text" : "password"} value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" required />
        <button
          type="button"
          aria-label={showConfirmPassword
            ? text(locale, "隐藏确认新密码", "Hide confirmed new password")
            : text(locale, "显示确认新密码", "Show confirmed new password")}
          aria-pressed={showConfirmPassword}
          onClick={() => setShowConfirmPassword((visible) => !visible)}
        >
          <Eye aria-hidden="true" />
        </button>
      </div>
      {notice ? <div className="alert portal-login-notice" role="status">{notice}</div> : null}
      {error ? <div className="alert alert-error portal-login-error" role="alert">{error}</div> : null}
      <button className="portal-security-action" type="submit" disabled={pending}>
        {pending ? text(locale, "处理中...", "Working...") : text(locale, "修改密码", "Change password")}
      </button>
    </form>
  );
}
