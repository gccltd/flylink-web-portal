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

/** True when Cognito refused the call for exceeding its attempt limit
 *  (ForgotPassword + ConfirmForgotPassword share one per-account
 *  quota), or when an already-mapped limit message comes back from
 *  the HTTP client layer. Used to start the local 15-minute pause. */
export function isPortalAuthLimitError(error: unknown): boolean {
  const text = errorText(error).toLowerCase();
  return text.includes("limitexceededexception")
    || text.includes("toomanyfailedattemptsexception")
    || text.includes("toomanyrequestsexception")
    || text.includes("attempt limit exceeded")
    || text.includes("操作次数过多")
    || text.includes("share one attempt limit");
}

export const PORTAL_FORGOT_LIMIT_MESSAGE = {
  zh: "操作次数过多：发送验证码和验证验证码共用次数限额，可能需要等待约 1 小时后再试。等待期间请勿连续点击；重置成功前，旧密码仍可登录。",
  en: "Too many attempts: sending and verifying codes share one attempt limit, so you may need to wait about 1 hour before trying again. Please do not keep clicking while you wait; your old password still works until the reset succeeds.",
} as const;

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

  // Attempt-limit refusals. On the forgot-password chain this is the
  // shared send/verify quota (may take ~1 hour to recover), NOT a
  // 15-minute account lockout -- never promise that here.
  if (isPortalAuthLimitError(error)
    || (context === "forgot"
      && (text.includes("password attempts exceeded") || text.includes("too many failed attempts")))) {
    if (context === "forgot") return pick(PORTAL_FORGOT_LIMIT_MESSAGE.zh, PORTAL_FORGOT_LIMIT_MESSAGE.en);
    return pick("操作过于频繁，请稍后再试。", "Too many attempts. Please try again later.");
  }
  if (text.includes("password attempts exceeded") || text.includes("too many failed attempts")) {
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
    if (context === "forgot") {
      return pick(
        "验证码不正确，请使用最新一封邮件里的验证码核对后重试；输错也会占用次数，请勿连续点击。",
        "The verification code is incorrect. Use the code from the latest email and check it before retrying; wrong entries also use up attempts, so please do not keep clicking.",
      );
    }
    return pick(
      "验证码不正确，请核对后重试。",
      "The verification code is incorrect. Check it and try again.",
    );
  }
  if (text.includes("expiredcodeexception") || text.includes("code has expired") || text.includes("expired code")) {
    if (context === "forgot") {
      return pick(
        "验证码已过期，请重新发送，并使用最新一封邮件里的验证码。",
        "The verification code has expired. Request a new one and use the code from the latest email.",
      );
    }
    return pick(
      "验证码已过期，请重新发送。",
      "The verification code has expired. Request a new one.",
    );
  }
  if (text.includes("invalidpasswordexception")
    || text.includes("passwordhistory")
    || text.includes("used recently")
    || text.includes("previously used")
    || text.includes("最近使用过的密码")) {
    // Cognito reports password-history reuse as InvalidPasswordException
    // with a "used recently" message; only claim history when that
    // detail is actually present, otherwise state the plain rule.
    if (text.includes("used recently") || text.includes("previously used")
      || text.includes("passwordhistory") || text.includes("最近使用过的密码")) {
      return pick(
        "新密码不能与最近使用过的密码相同，请换一个新密码。",
        "The new password cannot be one you used recently. Choose a different password.",
      );
    }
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
  if (text.includes("too many requests") || text.includes("rate_limited")) {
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
