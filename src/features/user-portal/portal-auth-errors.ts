// Auth error presentation: Cognito/backend errors arrive as English
// messages or exception names and must never be shown raw on the
// Chinese pages (Yi screenshot 2026-12-19: "Incorrect username or
// password." on the zh login page). Map every known auth failure to a
// clear localized message; unknown English text falls back instead of
// leaking through. English pages keep English copy.
export type PortalAuthErrorLocale = "zh" | "en";
export type PortalAuthErrorContext =
  | "login"
  | "register"
  | "forgot"
  | "changePassword"
  | "secondFactor"
  | "generic";

function errorText(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return `${error.name} ${typeof code === "string" ? code : ""} ${error.message}`;
  }
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    return [record.name, record.code, record.__type, record.message]
      .filter((value): value is string => typeof value === "string")
      .join(" ");
  }
  return String(error ?? "");
}

const CJK = /[\u3400-\u9fff]/;

export function portalAuthErrorMessage(
  error: unknown,
  locale: PortalAuthErrorLocale,
  fallback: string,
  context: PortalAuthErrorContext = "generic",
): string {
  const raw = errorText(error);
  const text = raw.toLowerCase();
  const zh = locale === "zh";
  const pick = (zhText: string, enText: string) => (zh ? zhText : enText);

  // Anti-enumeration on the forgot-password chain: an unregistered
  // or unconfirmed email must be indistinguishable from a wrong
  // code, never "not registered" / "not verified" (the HTTP layer
  // also swallows/strips these; this is the second line of defence).
  if (context === "forgot"
    && /usernot(found|confirmed)|user (does not exist|is not confirmed)/.test(text)) {
    return pick(
      "验证码不正确，请核对后重试。",
      "The verification code is incorrect. Check it and try again.",
    );
  }
  if (text.includes("password attempts exceeded") || text.includes("too many failed attempts")) {
    if (context === "forgot") {
      return pick("操作过于频繁，请稍后再试。", "Too many attempts. Please try again later.");
    }
    return pick(
      "密码尝试次数过多，账号已暂时锁定，请等待 15 分钟后再试。",
      "Too many password attempts. This account is temporarily locked; please wait 15 minutes and try again.",
    );
  }
  if (
    text.includes("usernotfoundexception")
    || text.includes("user does not exist")
    || text.includes("account not found")
  ) {
    return pick(
      "该邮箱尚未注册，请核对邮箱，或点击「立即注册」创建账号。",
      "No account exists for this email. Check the address, or register first.",
    );
  }
  if (text.includes("usernotconfirmedexception") || text.includes("user is not confirmed")) {
    return pick(
      "邮箱尚未验证，请先完成注册验证后再登录。",
      "This email is not verified yet. Finish registration verification first.",
    );
  }
  if (text.includes("usernameexistsexception") || text.includes("user already exists")) {
    return pick(
      "该邮箱已注册，请直接登录，或使用「忘记密码」找回。",
      "This email is already registered. Sign in, or use Forgot password.",
    );
  }
  if (
    (text.includes("codemismatchexception") && !text.includes("expiredcodeexception"))
    || text.includes("invalid verification code")
  ) {
    return pick(
      "验证码不正确，请核对后重试。",
      "The verification code is incorrect. Check it and try again.",
    );
  }
  if (text.includes("expiredcodeexception") || text.includes("code has expired") || text.includes("expired code")) {
    return pick(
      "验证码已过期，请重新发送。",
      "The verification code has expired. Request a new one.",
    );
  }
  if (text.includes("invalidpasswordexception")) {
    return pick(
      "密码不符合要求：至少 8 位，包含大写字母、数字和符号。",
      "Password must be at least 8 characters with an uppercase letter, a number, and a symbol.",
    );
  }
  if (text.includes("human_verification_wrong") || text.includes("human_verification_failed")) {
    return pick(
      "安全验证答错，请重新计算后重试。",
      "Security check answer is wrong. Recalculate and try again.",
    );
  }
  if (text.includes("human_verification_required")) {
    return pick("请完成安全验证。", "Please complete the security check.");
  }
  if (text.includes("human_verification_loading")) {
    return pick(
      "安全验证尚未加载，请稍后重试。",
      "The security check is still loading. Try again in a moment.",
    );
  }
  if (
    text.includes("incorrect username or password")
    || text.includes("notauthorizedexception")
  ) {
    if (context === "changePassword") {
      return pick("当前密码不正确，请核对后重试。", "The current password is incorrect.");
    }
    if (context === "forgot") {
      return pick("验证码不正确或已过期，请重新发送后再试。", "The code is incorrect or expired. Request a new one and try again.");
    }
    if (context === "secondFactor") {
      return pick("验证码不正确或已过期，请重新输入。", "The code is incorrect or expired. Enter it again.");
    }
    return pick(
      "账号或密码不正确，请核对邮箱和密码后重试。",
      "Incorrect email or password. Check both and try again.",
    );
  }
  if (
    text.includes("limitexceededexception")
    || text.includes("toomanyrequestsexception")
    || text.includes("too many requests")
    || text.includes("rate_limited")
  ) {
    return pick("操作过于频繁，请稍后再试。", "Too many attempts. Please try again later.");
  }
  if (text.includes("invalidparameterexception")) {
    return pick(
      "邮箱或密码格式无效，请核对后重试。",
      "The email or password format is invalid. Check and try again.",
    );
  }
  if (
    text.includes("failed to fetch")
    || text.includes("networkerror")
    || text.includes("network request failed")
    || text.includes("load failed")
  ) {
    return pick(
      "网络连接失败，请检查网络后重试。",
      "Network connection failed. Check your connection and try again.",
    );
  }
  if (text.includes("portal request failed")) {
    return pick(
      "服务暂时不可用，请稍后再试。",
      "Service is temporarily unavailable. Please try again later.",
    );
  }
  if (text.includes("payment_provider_checkout_unavailable")) {
    return pick(
      "暂时无法打开付款页面，请稍后重新提交订单。",
      "The payment page is not available yet. Try again shortly.",
    );
  }

  const message = error instanceof Error ? error.message.trim() : "";
  if (message && !message.startsWith("cognito_")) {
    // Already-localized copy passes through; raw text in the wrong
    // language never reaches the page.
    if (zh && CJK.test(message)) return message;
    if (!zh && !CJK.test(message) && !/^[a-z0-9_]+$/i.test(message)) return message;
  }
  if (fallback && (zh ? CJK.test(fallback) : !CJK.test(fallback))) return fallback;
  return pick("操作失败，请稍后重试。", "Something went wrong. Please try again later.");
}
