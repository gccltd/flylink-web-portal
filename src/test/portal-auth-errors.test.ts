import { describe, expect, it } from "vitest";
import { isPortalAuthLimitError, portalAuthErrorMessage } from "../features/user-portal/portal-auth-errors";

function cognitoError(name: string, message: string) {
  const error = new Error(message);
  error.name = name;
  return error;
}

describe("portalAuthErrorMessage", () => {
  it("localizes wrong credentials on the Chinese login page", () => {
    const error = cognitoError("NotAuthorizedException", "Incorrect username or password.");
    expect(portalAuthErrorMessage(error, "zh", "登录失败。", "login"))
      .toBe("账号或密码不正确，请核对邮箱和密码后重试。");
    expect(portalAuthErrorMessage(error, "en", "Sign-in failed.", "login"))
      .toBe("Incorrect email or password. Check both and try again.");
  });

  it("guides unregistered emails to register", () => {
    const error = cognitoError("UserNotFoundException", "User does not exist.");
    expect(portalAuthErrorMessage(error, "zh", "登录失败。", "login")).toContain("尚未注册");
    expect(portalAuthErrorMessage(error, "zh", "登录失败。", "login")).toContain("立即注册");
  });

  it("explains password-attempt lockout with a wait", () => {
    const error = cognitoError("NotAuthorizedException", "Password attempts exceeded");
    expect(portalAuthErrorMessage(error, "zh", "登录失败。", "login")).toContain("等待 15 分钟");
  });

  it("maps verification code errors", () => {
    expect(portalAuthErrorMessage(
      cognitoError("CodeMismatchException", "Invalid verification code provided, please try again."),
      "zh", "失败。", "register",
    )).toBe("验证码不正确，请核对后重试。");
    expect(portalAuthErrorMessage(
      cognitoError("ExpiredCodeException", "Invalid code provided, please request a code again."),
      "zh", "失败。", "forgot",
    )).toBe("验证码已过期，请重新发送，并使用最新一封邮件里的验证码。");
  });

  it("maps security-check and network failures", () => {
    expect(portalAuthErrorMessage(new Error("human_verification_wrong"), "zh", "失败。", "login"))
      .toBe("安全验证答错，请重新计算后重试。");
    expect(portalAuthErrorMessage(new TypeError("Failed to fetch"), "zh", "失败。", "login"))
      .toBe("网络连接失败，请检查网络后重试。");
  });

  it("never leaks raw English on Chinese pages or raw Chinese on English pages", () => {
    expect(portalAuthErrorMessage(new Error("Something exploded upstream"), "zh", "登录失败，请稍后重试。", "login"))
      .toBe("登录失败，请稍后重试。");
    expect(portalAuthErrorMessage(new Error("验证码发送失败，请稍后重试。"), "en", "Could not send the code.", "forgot"))
      .toBe("Could not send the code.");
  });

  it("forgot attempt-limit explains the shared quota, ~1 hour, old password; never a 15-minute lockout", () => {
    for (const name of ["LimitExceededException", "TooManyFailedAttemptsException", "TooManyRequestsException"]) {
      const error = new Error(`cognito_ForgotPassword_failed:${name}`);
      const zh = portalAuthErrorMessage(error, "zh", "失败。", "forgot");
      expect(zh).toContain("操作次数过多");
      expect(zh).toContain("共用次数限额");
      expect(zh).toContain("约 1 小时");
      expect(zh).toContain("旧密码仍可登录");
      expect(zh).not.toContain("锁定");
      expect(zh).not.toContain("15 分钟");
      const en = portalAuthErrorMessage(error, "en", "Failed.", "forgot");
      expect(en).toContain("share one attempt limit");
      expect(en).toContain("about 1 hour");
      expect(en).toContain("old password still works");
      expect(isPortalAuthLimitError(error)).toBe(true);
    }
    // The login lockout wording stays scoped to login.
    const login = cognitoError("NotAuthorizedException", "Password attempts exceeded");
    expect(portalAuthErrorMessage(login, "zh", "失败。", "login")).toContain("等待 15 分钟");
    expect(portalAuthErrorMessage(login, "zh", "失败。", "forgot")).not.toContain("锁定");
  });

  it("forgot code/password errors are distinguished without inventing a cause", () => {
    expect(portalAuthErrorMessage(
      new Error("cognito_ConfirmForgotPassword_failed:CodeMismatchException"),
      "zh", "失败。", "forgot",
    )).toContain("最新一封邮件");
    expect(portalAuthErrorMessage(
      new Error("cognito_ConfirmForgotPassword_failed:InvalidPasswordException:Password has been used recently. Please choose a different password."),
      "zh", "失败。", "forgot",
    )).toBe("新密码不能与最近使用过的密码相同，请换一个新密码。");
    expect(portalAuthErrorMessage(
      new Error("cognito_ConfirmForgotPassword_failed:InvalidPasswordException"),
      "zh", "失败。", "forgot",
    )).toContain("至少 8 位");
    expect(isPortalAuthLimitError(new Error("cognito_ConfirmForgotPassword_failed:CodeMismatchException"))).toBe(false);
  });

  it("keeps current-password wording in the change-password context", () => {
    const error = cognitoError("NotAuthorizedException", "Incorrect username or password.");
    expect(portalAuthErrorMessage(error, "zh", "失败。", "changePassword"))
      .toBe("当前密码不正确，请核对后重试。");
  });
});
