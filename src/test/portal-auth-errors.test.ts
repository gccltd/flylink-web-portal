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

  it("keeps current-password wording in the change-password context", () => {
    const error = cognitoError("NotAuthorizedException", "Incorrect username or password.");
    expect(portalAuthErrorMessage(error, "zh", "失败。", "changePassword"))
      .toBe("当前密码不正确，请核对后重试。");
  });
});
