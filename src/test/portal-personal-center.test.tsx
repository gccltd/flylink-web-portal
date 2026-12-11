import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PortalPersonalCenterPanel } from "../features/user-portal/profile/portal-personal-center-panel";
import { copyText } from "../shared/public/clipboard";

vi.mock("../shared/public/clipboard", () => ({ copyText: vi.fn(async () => true) }));

afterEach(() => {
  cleanup();
  vi.mocked(copyText).mockReset();
  vi.mocked(copyText).mockResolvedValue(true);
});

function renderPanel(overrides: {
  displayName?: string;
  passwordSet?: boolean;
  authenticatorBound?: boolean;
  authenticatorPending?: boolean;
  authenticatorError?: string;
  onChangePassword?: ((input: { currentPassword: string; newPassword: string }) => Promise<void>) | undefined;
  onStartAuthenticatorEnrollment?: () => Promise<void>;
} = {}) {
  const onChangePassword = "onChangePassword" in overrides
    ? overrides.onChangePassword
    : vi.fn(async () => undefined);
  const onStartAuthenticatorEnrollment = overrides.onStartAuthenticatorEnrollment
    ?? vi.fn(async () => undefined);
  render(
    <PortalPersonalCenterPanel
      locale="zh"
      profile={{
        authModeLabel: "密码登录",
        userRef: "a@example.com",
        displayName: overrides.displayName ?? "a@example.com",
        registeredAtLabel: "2026-11-19 10:00:00"
      }}
      security={{
        authenticatorBound: overrides.authenticatorBound ?? false,
        authenticatorPending: overrides.authenticatorPending ?? false,
        authenticatorError: overrides.authenticatorError,
        passwordSet: overrides.passwordSet ?? true,
        onStartAuthenticatorEnrollment,
        onChangePassword
      }}
    />
  );
  return { onChangePassword, onStartAuthenticatorEnrollment };
}

describe("merged account & security page", () => {
  it("shows the merged heading and real profile rows, with no fabricated fields", () => {
    renderPanel();
    expect(screen.getByRole("heading", { name: "账户与安全" })).toBeTruthy();
    expect(screen.getByText("统一管理账户资料、安全验证与登录设置。")).toBeTruthy();
    expect(screen.getByText("账户邮箱")).toBeTruthy();
    expect(screen.getAllByText("a@example.com")).toHaveLength(2);
    expect(screen.getByText("用户ID")).toBeTruthy();
    expect(screen.getByText("昵称")).toBeTruthy();
    expect(screen.getByText("未设置")).toBeTruthy();
    expect(screen.getByText("注册时间")).toBeTruthy();
    expect(screen.getByText("2026-11-19 10:00:00")).toBeTruthy();
    expect(screen.getByText("登录方式")).toBeTruthy();
    expect(screen.getByText("密码登录")).toBeTruthy();
    // No fabricated content: no edit entry (no edit-profile API exists),
    // no last-changed date (no source), no login history (no API),
    // no aggregate safety verdict, no login-protection / alert / risk rows.
    expect(screen.queryByText("编辑资料")).toBeNull();
    expect(screen.queryByText(/上次修改/)).toBeNull();
    expect(screen.queryByText("最近登录记录")).toBeNull();
    expect(screen.queryByText("账户安全良好")).toBeNull();
    expect(screen.queryByText("登录保护")).toBeNull();
    expect(screen.queryByText("异常提醒")).toBeNull();
    expect(screen.queryByText("账号风险")).toBeNull();
    // The old profile/security tabs are gone.
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("shows the nickname when it differs from the account email", () => {
    renderPanel({ displayName: "阿飞" });
    expect(screen.getByText("阿飞")).toBeTruthy();
    expect(screen.queryByText("未设置")).toBeNull();
  });

  it("copies the user ID and reports copy failure honestly", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "复制用户ID" }));
    await waitFor(() => expect(copyText).toHaveBeenCalledWith("a@example.com"));
    expect(await screen.findByText("已复制")).toBeTruthy();

    cleanup();
    vi.mocked(copyText).mockRejectedValueOnce(new Error("denied"));
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "复制用户ID" }));
    expect(await screen.findByText(/复制失败/)).toBeTruthy();
  });

  it("password card opens the change dialog; submit calls the real handler", async () => {
    const { onChangePassword } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "修改密码" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "修改密码" })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("当前密码", { exact: true }), { target: { value: "OldPass1!" } });
    fireEvent.change(within(dialog).getByLabelText("新密码", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.change(within(dialog).getByLabelText("确认新密码", { exact: true }), { target: { value: "NewPass1!" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "修改密码" }));
    await waitFor(() => expect(onChangePassword).toHaveBeenCalledWith({
      currentPassword: "OldPass1!", newPassword: "NewPass1!",
    }));
    expect(await within(dialog).findByText("密码已修改。")).toBeTruthy();
  });

  it("password card without a change handler offers no change button", () => {
    renderPanel({ onChangePassword: undefined });
    expect(screen.queryByRole("button", { name: "修改密码" })).toBeNull();
  });

  it("password card without password sign-in claims no password is set", () => {
    renderPanel({ passwordSet: false });
    expect(screen.getAllByText("未使用密码登录").length).toBeGreaterThan(0);
    expect(screen.queryByText("已设置")).toBeNull();
  });

  it("authenticator card binds through the existing enrollment flow", async () => {
    const { onStartAuthenticatorEnrollment } = renderPanel();
    expect(screen.getAllByText("未绑定")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "立即绑定" }));
    await waitFor(() => expect(onStartAuthenticatorEnrollment).toHaveBeenCalledTimes(1));
  });

  it("bound authenticator shows bound and disables binding", () => {
    renderPanel({ authenticatorBound: true });
    expect(screen.getAllByText("已绑定")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "身份验证器已绑定" })).toBeDisabled();
  });

  it("authenticator start failure surfaces the real error", () => {
    renderPanel({ authenticatorError: "身份验证器绑定失败，请稍后重试。" });
    expect(screen.getByText("身份验证器绑定失败，请稍后重试。")).toBeTruthy();
  });

  it("security status card lists only authenticator and password, with no action buttons", () => {
    renderPanel();
    const card = screen.getByRole("heading", { name: "安全状态" }).closest("section");
    expect(card).toBeTruthy();
    expect(within(card as HTMLElement).getByText("登录密码")).toBeTruthy();
    expect(within(card as HTMLElement).getByText("双重验证（2FA）")).toBeTruthy();
    expect(within(card as HTMLElement).queryByRole("button")).toBeNull();
    expect(within(card as HTMLElement).queryByRole("link")).toBeNull();
  });
});
