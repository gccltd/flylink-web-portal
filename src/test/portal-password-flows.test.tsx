import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PortalChangePasswordForm,
  PortalForgotPasswordForm,
  isPortalPasswordReady,
} from "../features/user-portal/portal-password-flows";
import {
  portalCognitoChangePassword,
  portalCognitoConfirmForgotPassword,
  portalCognitoForgotPassword,
} from "../features/user-portal/portal-cognito-auth";
import { createHttpUserPortalClient } from "../features/user-portal/user-portal-http";

afterEach(() => cleanup());

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json" },
  });
}

describe("cognito password APIs", () => {
  it("forgot/confirm/change post the right Cognito targets and fields", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}));
    await portalCognitoForgotPassword("a@example.com", fetchImpl as never);
    await portalCognitoConfirmForgotPassword("a@example.com", "123456", "NewPass1!", fetchImpl as never);
    await portalCognitoChangePassword("tok", "OldPass1!", "NewPass1!", fetchImpl as never);
    const calls = fetchImpl.mock.calls as unknown as [string, RequestInit][];
    const targets = calls.map(([, init]) =>
      (init.headers as Record<string, string>)["x-amz-target"]);
    expect(targets).toEqual([
      "AWSCognitoIdentityProviderService.ForgotPassword",
      "AWSCognitoIdentityProviderService.ConfirmForgotPassword",
      "AWSCognitoIdentityProviderService.ChangePassword",
    ]);
    expect(JSON.parse(String(calls[0][1].body))).toMatchObject({ Username: "a@example.com" });
    expect(JSON.parse(String(calls[1][1].body))).toMatchObject({
      Username: "a@example.com", ConfirmationCode: "123456", Password: "NewPass1!",
    });
    expect(JSON.parse(String(calls[2][1].body))).toEqual({
      AccessToken: "tok", PreviousPassword: "OldPass1!", ProposedPassword: "NewPass1!",
    });
  });
});

describe("password flow client wiring", () => {
  it("forgot hides account existence; confirm clears stored session; errors map", async () => {
    const clear = vi.fn();
    const client = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoClearSession: clear,
      cognitoForgotPassword: async () => {
        throw new Error("cognito_ForgotPassword_failed:UserNotFoundException");
      },
      cognitoConfirmForgotPassword: async () => undefined,
    });
    await expect(client.requestPasswordReset?.({ email: "A@Example.com" })).resolves.toBeUndefined();
    await client.confirmPasswordReset?.({ email: "a@example.com", code: "123456", newPassword: "NewPass1!" });
    expect(clear).toHaveBeenCalled();

    const badCode = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoConfirmForgotPassword: async () => {
        throw new Error("cognito_ConfirmForgotPassword_failed:CodeMismatchException");
      },
    });
    await expect(badCode.confirmPasswordReset?.({
      email: "a@example.com", code: "000000", newPassword: "NewPass1!",
    })).rejects.toThrow("验证码不正确");
  });

  it("change password uses the signed-in access token; wrong current maps", async () => {
    const change = vi.fn(async () => undefined);
    const client = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch: async () => jsonResponse({ account: { id: "acct-1", status: "active" } }),
      cognitoChangePassword: change,
    });
    await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw",
      humanVerification: { challengeId: "s", challengeAnswer: "s", honeypot: "" } as never,
    });
    await client.changePassword?.({ currentPassword: "OldPass1!", newPassword: "NewPass1!" });
    expect(change).toHaveBeenCalledWith("tok", "OldPass1!", "NewPass1!");

    const wrong = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoStoredEmail: () => "a@example.com",
      cognitoRefresh: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoChangePassword: async () => {
        throw new Error("cognito_ChangePassword_failed:NotAuthorizedException");
      },
    });
    await expect(wrong.changePassword?.({
      currentPassword: "bad", newPassword: "NewPass1!",
    })).rejects.toThrow("当前密码不正确");
  });

  it("flag off: password flows fail closed without Cognito", async () => {
    const client = createHttpUserPortalClient({ cognitoLoginEnabled: false });
    await expect(client.requestPasswordReset?.({ email: "a@example.com" })).rejects.toThrow("暂不可用");
    await expect(client.changePassword?.({
      currentPassword: "x", newPassword: "NewPass1!",
    })).rejects.toThrow("暂不可用");
  });
});

describe("password flow forms", () => {
  it("password rule matches registration", () => {
    expect(isPortalPasswordReady("NewPass1!")).toBe(true);
    expect(isPortalPasswordReady("newpass1!")).toBe(false);
    expect(isPortalPasswordReady("NewPass!")).toBe(false);
  });

  it("forgot form: send code then reset", async () => {
    const onRequestCode = vi.fn(async () => undefined);
    const onConfirmReset = vi.fn(async () => undefined);
    render(<PortalForgotPasswordForm locale="zh" initialEmail="a@example.com"
      onRequestCode={onRequestCode} onConfirmReset={onConfirmReset} onBackToLogin={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "发送邮箱验证码" }));
    await waitFor(() => expect(onRequestCode).toHaveBeenCalledWith("a@example.com"));
    expect(await screen.findByText(/验证码已发送/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("邮箱验证码", { exact: true }), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText("新密码", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.change(screen.getByLabelText("确认新密码", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.click(screen.getByRole("button", { name: "重置密码" }));
    await waitFor(() => expect(onConfirmReset).toHaveBeenCalledWith({
      email: "a@example.com", code: "123456", newPassword: "NewPass1!",
    }));
    expect(await screen.findByText(/密码已重置/)).toBeTruthy();
  });

  it("change form rejects mismatch and same password, then succeeds", async () => {
    const onChangePassword = vi.fn(async () => undefined);
    render(<PortalChangePasswordForm locale="zh" onChangePassword={onChangePassword} />);
    fireEvent.change(screen.getByLabelText("当前密码", { exact: true }), { target: { value: "OldPass1!" } });
    fireEvent.change(screen.getByLabelText("新密码", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.change(screen.getByLabelText("确认新密码", { exact: true }), { target: { value: "NewPass2!" } });
    fireEvent.click(screen.getByRole("button", { name: "修改密码" }));
    expect(await screen.findByText(/不一致/)).toBeTruthy();
    expect(onChangePassword).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("确认新密码", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.click(screen.getByRole("button", { name: "修改密码" }));
    await waitFor(() => expect(onChangePassword).toHaveBeenCalledWith({
      currentPassword: "OldPass1!", newPassword: "NewPass1!",
    }));
    expect(await screen.findByText("密码已修改。")).toBeTruthy();
  });

  it("change form toggles password visibility per field", () => {
    const onChangePassword = vi.fn(async () => undefined);
    render(<PortalChangePasswordForm locale="zh" onChangePassword={onChangePassword} />);
    const newPassword = screen.getByLabelText("新密码", { exact: true }) as HTMLInputElement;
    expect(newPassword.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "显示新密码" }));
    expect(newPassword.type).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: "隐藏新密码" }));
    expect(newPassword.type).toBe("password");
    const currentPassword = screen.getByLabelText("当前密码", { exact: true }) as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: "显示当前密码" }));
    expect(currentPassword.type).toBe("text");
    expect(newPassword.type).toBe("password");
  });
});
