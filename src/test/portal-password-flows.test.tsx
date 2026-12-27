import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PortalChangePasswordForm,
  PortalForgotPasswordForm,
  isPortalForgotLimitError,
  isPortalPasswordReady,
  portalForgotErrorMessage,
} from "../features/user-portal/portal-password-flows";
import {
  portalCognitoChangePassword,
  portalCognitoConfirmForgotPassword,
  portalCognitoForgotPassword,
} from "../features/user-portal/portal-cognito-auth";
import { createHttpUserPortalClient } from "../features/user-portal/user-portal-http";

afterEach(() => { cleanup(); window.localStorage.clear(); vi.useRealTimers(); });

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

  it("attempt-limit and history errors map with the exception code preserved", async () => {
    const limited = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoForgotPassword: async () => {
        throw new Error("cognito_ForgotPassword_failed:TooManyFailedAttemptsException");
      },
      cognitoConfirmForgotPassword: async () => {
        throw new Error("cognito_ConfirmForgotPassword_failed:LimitExceededException");
      },
    });
    const sendError = await limited.requestPasswordReset?.({ email: "a@example.com" })
      .catch((e: unknown) => e) as Error & { code?: string };
    expect(sendError.message).toContain("操作次数过多");
    expect(sendError.message).toContain("约 1 小时");
    expect(sendError.message).toContain("旧密码仍可登录");
    expect(sendError.code).toBe("TooManyFailedAttemptsException");
    const confirmError = await limited.confirmPasswordReset?.({
      email: "a@example.com", code: "123456", newPassword: "NewPass1!",
    }).catch((e: unknown) => e) as Error & { code?: string };
    expect(confirmError.code).toBe("LimitExceededException");

    const history = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoConfirmForgotPassword: async () => {
        throw new Error("cognito_ConfirmForgotPassword_failed:InvalidPasswordException:Password has been used recently. Please choose a different password.");
      },
    });
    await expect(history.confirmPasswordReset?.({
      email: "a@example.com", code: "123456", newPassword: "NewPass1!",
    })).rejects.toThrow("最近使用过的密码");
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

describe("forgot form anti-misclick guard", () => {
  const guardKey = "portal-forgot-password-guard-v1";

  function renderForgot(overrides: {
    locale?: "zh" | "en";
    onRequestCode?: (email: string) => Promise<void>;
    onConfirmReset?: (input: { email: string; code: string; newPassword: string }) => Promise<void>;
  } = {}) {
    const onRequestCode = vi.fn(overrides.onRequestCode ?? (async () => undefined));
    const onConfirmReset = vi.fn(overrides.onConfirmReset ?? (async () => undefined));
    const view = render(<PortalForgotPasswordForm locale={overrides.locale ?? "zh"}
      initialEmail="a@example.com" onRequestCode={onRequestCode}
      onConfirmReset={onConfirmReset} onBackToLogin={() => undefined} />);
    return { ...view, onRequestCode, onConfirmReset };
  }

  it("shows always-visible hints and the anti-enumeration send notice", async () => {
    const { onRequestCode } = renderForgot();
    expect(screen.getByText(/未注册的邮箱也会显示相同的发送提示/)).toBeTruthy();
    expect(screen.getByText(/1 小时内有效；发送和验证共用次数限额/)).toBeTruthy();
    expect(screen.getByText(/至少 8 位，包含大写字母、数字和符号/)).toBeTruthy();
    expect((screen.getByLabelText("邮箱验证码", { exact: true }) as HTMLInputElement)
      .getAttribute("aria-describedby")).toBe("portal-reset-code-hint");
    fireEvent.click(screen.getByRole("button", { name: "发送邮箱验证码" }));
    await waitFor(() => expect(onRequestCode).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/如果该邮箱已注册/)).toBeTruthy();
    expect(screen.getByText(/旧验证码可能失效/)).toBeTruthy();
    expect(screen.getAllByText(/请勿连续点击/).length).toBeGreaterThan(0);
  });

  it("60s resend cooldown after send, kept across refresh, no sensitive data stored", async () => {
    const first = renderForgot();
    fireEvent.click(screen.getByRole("button", { name: "发送邮箱验证码" }));
    await waitFor(() => expect(first.onRequestCode).toHaveBeenCalledTimes(1));
    const cooling = await screen.findByRole("button", { name: "重新发送验证码（冷却中）" });
    expect(screen.getByText(/重新发送验证码（1 分 0 秒）/)).toBeTruthy();
    expect(cooling.getAttribute("aria-live")).toBeNull();
    expect((cooling as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(cooling);
    expect(first.onRequestCode).toHaveBeenCalledTimes(1);
    const stored = window.localStorage.getItem(guardKey) ?? "";
    expect(stored).toContain("a@example.com");
    expect(stored).not.toMatch(/123456|NewPass|password|code"/i);
    // Refresh: a fresh mount for the same email is still cooling down.
    first.unmount();
    renderForgot();
    const afterRefresh = screen.getByRole("button", { name: "重新发送验证码（冷却中）" });
    expect((afterRefresh as HTMLButtonElement).disabled).toBe(true);
    // A different email is not blocked by this email's cooldown, and
    // switching back restores it.
    fireEvent.change(screen.getByLabelText("邮箱", { exact: true }),
      { target: { value: "b@example.com" } });
    expect((screen.getByRole("button", { name: "发送邮箱验证码" }) as HTMLButtonElement)
      .disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("邮箱", { exact: true }),
      { target: { value: "A@Example.com" } });
    expect((screen.getByRole("button", { name: "重新发送验证码（冷却中）" }) as HTMLButtonElement)
      .disabled).toBe(true);
  });

  it("expired cooldown allows resend again", () => {
    window.localStorage.setItem(guardKey, JSON.stringify({
      "a@example.com": {
        lastSentAt: Date.now() - 61_000,
        cooldownUntil: Date.now() - 1_000,
      },
    }));
    renderForgot();
    const button = screen.getByRole("button", { name: "重新发送验证码" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("repeat clicks during a pending send/submit fire once", async () => {
    let releaseSend: () => void = () => undefined;
    const { onRequestCode, onConfirmReset } = renderForgot({
      onRequestCode: () => new Promise<void>((resolve) => { releaseSend = resolve; }),
    });
    const send = screen.getByRole("button", { name: "发送邮箱验证码" });
    fireEvent.click(send); fireEvent.click(send); fireEvent.click(send);
    expect(onRequestCode).toHaveBeenCalledTimes(1);
    releaseSend();
    await waitFor(() => expect(screen.getByText(/验证码已发送/)).toBeTruthy());
    fireEvent.change(screen.getByLabelText("邮箱验证码", { exact: true }), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText("新密码", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.change(screen.getByLabelText("确认新密码", { exact: true }), { target: { value: "NewPass1!" } });
    const submit = screen.getByRole("button", { name: "重置密码" });
    fireEvent.click(submit); fireEvent.click(submit);
    await waitFor(() => expect(onConfirmReset).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/密码已重置/)).toBeTruthy();
    // Success clears sensitive fields and the stored guard entry.
    expect((screen.getByLabelText("邮箱验证码", { exact: true }) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("新密码", { exact: true }) as HTMLInputElement).value).toBe("");
    expect(window.localStorage.getItem(guardKey)).toBeNull();
  });

  it("attempt-limit on send pauses send+submit 15 minutes, kept across refresh", async () => {
    const first = renderForgot({
      onRequestCode: async () => {
        const err = new Error("操作次数过多：发送验证码和验证验证码共用次数限额，可能需要等待约 1 小时后再试。等待期间请勿连续点击；重置成功前，旧密码仍可登录。") as Error & { code?: string };
        err.code = "LimitExceededException";
        throw err;
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "发送邮箱验证码" }));
    expect(await screen.findByText(/本地已暂停发送和提交，还剩 1[45] 分 \d+ 秒/)).toBeTruthy();
    expect(screen.getAllByText(/旧密码仍可登录/).length).toBeGreaterThan(0);
    const blockedNotice = screen.getByText(/还剩 1[45] 分/).closest("div");
    expect(blockedNotice?.getAttribute("role")).toBeNull();
    expect(screen.getByText(/本地已暂停发送和提交约 15 分钟/).className).toContain("sr-only");
    expect((screen.getByRole("button", { name: "发送已暂停，请等待后再发送" }) as HTMLButtonElement)
      .disabled).toBe(true);
    expect((screen.getByRole("button", { name: "重置密码（已暂停，请等待）" }) as HTMLButtonElement)
      .disabled).toBe(true);
    const stored = JSON.parse(window.localStorage.getItem(guardKey) ?? "{}");
    expect(stored["a@example.com"].blockedUntil).toBeGreaterThan(Date.now() + 14 * 60_000);
    first.unmount();
    renderForgot();
    expect(screen.getAllByText(/本地已暂停发送和提交/).length).toBeGreaterThan(0);
    expect((screen.getByRole("button", { name: "重置密码（已暂停，请等待）" }) as HTMLButtonElement)
      .disabled).toBe(true);
  });

  it("attempt-limit on confirm keeps inputs and pauses; expired pause re-enables", async () => {
    const { onConfirmReset } = renderForgot({
      onConfirmReset: async () => {
        throw new Error("cognito_ConfirmForgotPassword_failed:TooManyFailedAttemptsException");
      },
    });
    fireEvent.change(screen.getByLabelText("邮箱验证码", { exact: true }), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText("新密码", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.change(screen.getByLabelText("确认新密码", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.click(screen.getByRole("button", { name: "重置密码" }));
    expect(await screen.findByText(/操作次数过多/)).toBeTruthy();
    expect(onConfirmReset).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText("邮箱验证码", { exact: true }) as HTMLInputElement).value).toBe("123456");
    expect((screen.getByLabelText("新密码", { exact: true }) as HTMLInputElement).value).toBe("NewPass1!");
    expect((screen.getByRole("button", { name: "重置密码（已暂停，请等待）" }) as HTMLButtonElement)
      .disabled).toBe(true);
    cleanup();
    window.localStorage.setItem(guardKey, JSON.stringify({
      "a@example.com": { blockedUntil: Date.now() - 1_000 },
    }));
    renderForgot();
    expect((screen.getByRole("button", { name: "发送邮箱验证码" }) as HTMLButtonElement)
      .disabled).toBe(false);
    expect((screen.getByRole("button", { name: "重置密码" }) as HTMLButtonElement)
      .disabled).toBe(false);
  });

  it("wrong code keeps inputs without starting the limit pause; English copy syncs", async () => {
    renderForgot({
      locale: "en",
      onConfirmReset: async () => {
        throw new Error("cognito_ConfirmForgotPassword_failed:CodeMismatchException");
      },
    });
    expect(screen.getByText(/valid for 1 hour/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Email code", { exact: true }), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText("New password", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.change(screen.getByLabelText("Confirm new password", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByText(/code from the latest email/)).toBeTruthy();
    expect((screen.getByLabelText("Email code", { exact: true }) as HTMLInputElement).value).toBe("123456");
    expect((screen.getByRole("button", { name: "Send email code" }) as HTMLButtonElement)
      .disabled).toBe(false);
  });
});

describe("forgot anti-enumeration (http client + form)", () => {
  const guardKey = "portal-forgot-password-guard-v1";

  it("send: unregistered and unconfirmed both resolve like a normal send", async () => {
    for (const name of ["UserNotFoundException", "UserNotConfirmedException"]) {
      const client = createHttpUserPortalClient({
        cognitoLoginEnabled: true,
        cognitoForgotPassword: async () => {
          throw new Error(`cognito_ForgotPassword_failed:${name}`);
        },
      });
      await expect(client.requestPasswordReset?.({ email: "ghost@example.com" }))
        .resolves.toBeUndefined();
    }
  });

  it("confirm: unregistered/unconfirmed look exactly like a wrong code, no revealing code", async () => {
    for (const name of ["UserNotFoundException", "UserNotConfirmedException"]) {
      const client = createHttpUserPortalClient({
        cognitoLoginEnabled: true,
        cognitoConfirmForgotPassword: async () => {
          throw new Error(`cognito_ConfirmForgotPassword_failed:${name}`);
        },
      });
      const err = await client.confirmPasswordReset?.({
        email: "ghost@example.com", code: "123456", newPassword: "NewPass1!",
      }).catch((e: unknown) => e) as Error & { code?: string };
      expect(err.message).toContain("验证码不正确");
      expect(err.message).not.toContain("尚未注册");
      expect(err.message).not.toContain("尚未验证");
      expect(err.code).toBe("CodeMismatchException");
      // Form layer, both locales, same indistinct copy.
      expect(portalForgotErrorMessage(err, "zh", "失败。")).toContain("验证码不正确");
      expect(portalForgotErrorMessage(err, "en", "Failed.")).toContain("verification code is incorrect");
      expect(portalForgotErrorMessage(
        new Error(`cognito_ConfirmForgotPassword_failed:${name}`), "zh", "失败。",
      )).toContain("验证码不正确");
      expect(portalForgotErrorMessage(
        new Error(`cognito_ConfirmForgotPassword_failed:${name}`), "en", "Failed.",
      )).not.toMatch(/not registered|not verified|no account/i);
    }
  });

  it("form: send to unregistered/unconfirmed shows the same sent notice (zh+en)", async () => {
    for (const locale of ["zh", "en"] as const) {
      const client = createHttpUserPortalClient({
        cognitoLoginEnabled: true,
        cognitoForgotPassword: async () => {
          throw new Error("cognito_ForgotPassword_failed:UserNotConfirmedException");
        },
        cognitoConfirmForgotPassword: async () => {
          throw new Error("cognito_ConfirmForgotPassword_failed:UserNotFoundException");
        },
      });
      render(<PortalForgotPasswordForm locale={locale} initialEmail="ghost@example.com"
        onRequestCode={(email) => client.requestPasswordReset!({ email })}
        onConfirmReset={(input) => client.confirmPasswordReset!(input)}
        onBackToLogin={() => undefined} />);
      fireEvent.click(screen.getByRole("button", {
        name: locale === "zh" ? "发送邮箱验证码" : "Send email code",
      }));
      expect(await screen.findByText(locale === "zh" ? /如果该邮箱已注册/ : /If this email is registered/))
        .toBeTruthy();
      fireEvent.change(screen.getByLabelText(locale === "zh" ? "邮箱验证码" : "Email code", { exact: true }),
        { target: { value: "123456" } });
      fireEvent.change(screen.getByLabelText(locale === "zh" ? "新密码" : "New password", { exact: true }),
        { target: { value: "NewPass1!" } });
      fireEvent.change(screen.getByLabelText(locale === "zh" ? "确认新密码" : "Confirm new password", { exact: true }),
        { target: { value: "NewPass1!" } });
      fireEvent.click(screen.getByRole("button", {
        name: locale === "zh" ? "重置密码" : "Reset password",
      }));
      expect(await screen.findByText(locale === "zh" ? /验证码不正确/ : /verification code is incorrect/))
        .toBeTruthy();
      expect(document.body.textContent).not.toMatch(/尚未注册|尚未验证|not registered|not verified/i);
      cleanup();
      window.localStorage.clear();
    }
  });

  it("forgot wrapper: limit/history/expired copy, limit detection", () => {
    const limit = new Error("cognito_ForgotPassword_failed:TooManyFailedAttemptsException");
    expect(isPortalForgotLimitError(limit)).toBe(true);
    const zh = portalForgotErrorMessage(limit, "zh", "失败。");
    expect(zh).toContain("共用次数限额");
    expect(zh).toContain("约 1 小时");
    expect(zh).not.toContain("锁定");
    expect(portalForgotErrorMessage(limit, "en", "Failed.")).toContain("share one attempt limit");
    expect(portalForgotErrorMessage(
      new Error("cognito_ConfirmForgotPassword_failed:ExpiredCodeException"), "zh", "失败。",
    )).toContain("最新一封邮件");
    expect(portalForgotErrorMessage(
      new Error("cognito_ConfirmForgotPassword_failed:InvalidPasswordException:Password has been used recently."),
      "zh", "失败。",
    )).toContain("最近使用过的密码");
    expect(isPortalForgotLimitError(new Error("cognito_x_failed:CodeMismatchException"))).toBe(false);
  });

  it("non-limit send failure starts a short cooldown", async () => {
    const onRequestCode = vi.fn(async () => { throw new Error("network down"); });
    render(<PortalForgotPasswordForm locale="zh" initialEmail="a@example.com"
      onRequestCode={onRequestCode} onConfirmReset={async () => undefined}
      onBackToLogin={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "发送邮箱验证码" }));
    const cooling = await screen.findByRole("button", { name: "重新发送验证码（冷却中）" });
    expect((cooling as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/重新发送验证码（10 秒）/)).toBeTruthy();
    const stored = JSON.parse(window.localStorage.getItem(guardKey) ?? "{}");
    expect(stored["a@example.com"].cooldownUntil).toBeLessThanOrEqual(Date.now() + 10_000);
    expect(stored["a@example.com"].lastSentAt).toBeUndefined();
  });

  it("another tab's pause is honoured on send/submit (storage re-read + event)", async () => {
    const onRequestCode = vi.fn(async () => undefined);
    const onConfirmReset = vi.fn(async () => undefined);
    render(<PortalForgotPasswordForm locale="zh" initialEmail="a@example.com"
      onRequestCode={onRequestCode} onConfirmReset={onConfirmReset}
      onBackToLogin={() => undefined} />);
    // Simulate another tab writing a pause after this tab mounted.
    window.localStorage.setItem(guardKey, JSON.stringify({
      "a@example.com": { blockedUntil: Date.now() + 15 * 60_000 },
    }));
    fireEvent.click(screen.getByRole("button", { name: "发送邮箱验证码" }));
    expect(onRequestCode).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "发送已暂停，请等待后再发送" })).toBeTruthy();
    // Storage event syncs a cleared guard back to enabled.
    window.localStorage.removeItem(guardKey);
    fireEvent(window, new StorageEvent("storage", { key: guardKey }));
    expect((await screen.findByRole("button", { name: "发送邮箱验证码" }) as HTMLButtonElement)
      .disabled).toBe(false);
  });

  it("tampered far-future timestamps are clamped; expired entries written back cleaned", async () => {
    window.localStorage.setItem(guardKey, JSON.stringify({
      "a@example.com": { blockedUntil: Date.now() + 365 * 24 * 3600_000 },
      "old@example.com": { lastSentAt: Date.now() - 2 * 3600_000, cooldownUntil: Date.now() - 1000 },
    }));
    render(<PortalForgotPasswordForm locale="zh" initialEmail="a@example.com"
      onRequestCode={async () => undefined} onConfirmReset={async () => undefined}
      onBackToLogin={() => undefined} />);
    // Clamped to the 15-minute pause, not a year.
    expect(screen.getByText(/还剩 1[45] 分 \d+ 秒/)).toBeTruthy();
    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem(guardKey) ?? "{}");
      expect(stored["old@example.com"]).toBeUndefined();
    });
  });
});
