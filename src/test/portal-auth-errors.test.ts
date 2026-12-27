import { describe, expect, it } from "vitest";
import { portalAuthErrorMessage } from "../features/user-portal/portal-auth-errors";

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
    )).toBe("验证码已过期，请重新发送。");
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

  it("forgot context never reveals unregistered/unconfirmed (anti-enumeration)", () => {
    for (const name of ["UserNotFoundException", "UserNotConfirmedException"]) {
      const error = new Error(`cognito_ConfirmForgotPassword_failed:${name}`);
      const zh = portalAuthErrorMessage(error, "zh", "失败。", "forgot");
      expect(zh).toBe("验证码不正确，请核对后重试。");
      expect(zh).not.toContain("尚未注册");
      expect(zh).not.toContain("尚未验证");
      const en = portalAuthErrorMessage(error, "en", "Failed.", "forgot");
      expect(en).toBe("The verification code is incorrect. Check it and try again.");
      // Even if a code property rides along, forgot stays suppressed.
      const withCode = new Error("验证码不正确") as Error & { code?: string };
      withCode.code = name;
      expect(portalAuthErrorMessage(withCode, "zh", "失败。", "forgot"))
        .toBe("验证码不正确，请核对后重试。");
    }
    // Login/register keep their existing guidance.
    expect(portalAuthErrorMessage(
      cognitoError("UserNotFoundException", "User does not exist."), "zh", "失败。", "login",
    )).toContain("尚未注册");
  });

  it("limit mapping stays scoped: login/register/secondFactor unchanged", () => {
    const limit = new Error("cognito_ForgotPassword_failed:LimitExceededException");
    for (const context of ["login", "register", "secondFactor"] as const) {
      expect(portalAuthErrorMessage(limit, "zh", "失败。", context))
        .toBe("操作过于频繁，请稍后再试。");
    }
    // TooManyFailedAttemptsException outside forgot is not remapped
    // to the forgot shared-quota copy.
    const failed = new Error("cognito_x_failed:TooManyFailedAttemptsException");
    expect(portalAuthErrorMessage(failed, "zh", "失败，请稍后重试。", "login"))
      .toBe("失败，请稍后重试。");
    // Login lockout wording remains; forgot never promises it.
    const login = cognitoError("NotAuthorizedException", "Password attempts exceeded");
    expect(portalAuthErrorMessage(login, "zh", "失败。", "login")).toContain("等待 15 分钟");
    expect(portalAuthErrorMessage(login, "zh", "失败。", "forgot")).not.toContain("锁定");
    expect(portalAuthErrorMessage(login, "zh", "失败。", "forgot")).not.toContain("15 分钟");
  });

  it("keeps current-password wording in the change-password context", () => {
    const error = cognitoError("NotAuthorizedException", "Incorrect username or password.");
    expect(portalAuthErrorMessage(error, "zh", "失败。", "changePassword"))
      .toBe("当前密码不正确，请核对后重试。");
  });
});
