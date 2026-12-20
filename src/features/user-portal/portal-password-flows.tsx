import { useState, type FormEvent } from "react";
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
  const [codeSent, setCodeSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function requestCode() {
    setError(""); setNotice(""); setPending(true);
    try {
      await onRequestCode(email.trim());
      setCodeSent(true);
      setNotice(text(locale,
        "如果该邮箱已注册，验证码已发送到邮箱，请查收（包括垃圾邮件）。",
        "If this email is registered, a code has been sent. Check your inbox and spam folder."));
    } catch (err) {
      setError(portalAuthErrorMessage(err, locale, text(locale, "验证码发送失败，请稍后重试。", "Could not send the code. Try again later."), "forgot"));
    } finally { setPending(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(""); setNotice("");
    if (!isPortalPasswordReady(newPassword)) {
      setError(PASSWORD_RULE[locale]); return;
    }
    if (newPassword !== confirmPassword) {
      setError(text(locale, "两次输入的新密码不一致。", "The new passwords do not match.")); return;
    }
    setPending(true);
    try {
      await onConfirmReset({ email: email.trim(), code: code.trim(), newPassword });
      setNewPassword(""); setConfirmPassword(""); setCode("");
      setNotice(text(locale, "密码已重置，请用新密码登录。", "Password reset. Sign in with your new password."));
    } catch (err) {
      setError(portalAuthErrorMessage(err, locale, text(locale, "密码重置失败，请稍后重试。", "Password reset failed. Try again later."), "forgot"));
    } finally { setPending(false); }
  }

  return (
    <form className="portal-login-form" onSubmit={submit}>
      <label htmlFor="portal-reset-email">{text(locale, "邮箱", "Email")}</label>
      <input id="portal-reset-email" type="email" value={email}
        onChange={(e) => setEmail(e.target.value)} autoComplete="username"
        placeholder={text(locale, "请输入注册邮箱", "Enter your account email")} required />
      <button className="portal-login-secondary" type="button" disabled={pending || !email.trim()}
        onClick={() => void requestCode()}>
        {codeSent ? text(locale, "重新发送验证码", "Resend code") : text(locale, "发送邮箱验证码", "Send email code")}
      </button>
      <label htmlFor="portal-reset-code">{text(locale, "邮箱验证码", "Email code")}</label>
      <input id="portal-reset-code" value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
        inputMode="numeric" autoComplete="one-time-code" placeholder="000000" required />
      <label htmlFor="portal-reset-new-password">{text(locale, "新密码", "New password")}</label>
      <input id="portal-reset-new-password" type="password" value={newPassword}
        onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" required />
      <small>{PASSWORD_RULE[locale]}</small>
      <label htmlFor="portal-reset-confirm-password">{text(locale, "确认新密码", "Confirm new password")}</label>
      <input id="portal-reset-confirm-password" type="password" value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" required />
      {notice ? <div className="alert portal-login-notice" role="status">{notice}</div> : null}
      {error ? <div className="alert alert-error portal-login-error" role="alert">{error}</div> : null}
      <button className="portal-login-submit" type="submit" disabled={pending}>
        {pending ? text(locale, "处理中...", "Working...") : text(locale, "重置密码", "Reset password")}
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
