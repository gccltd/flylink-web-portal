// Load-state audit, Phase 2 track A.
//
// Profile / account & security view (#portal=profile, the merged account
// & security page). The panel itself is presentational: its security data
// arrives from fetchSecurityState (see load-http-business-timeout.test.ts
// for the wire behaviour — since the P1-04 fix the security read is
// bounded to 15 s and degrades to fallback flags marked degraded instead
// of failing hydration). These tests pin what the panel renders for
// each security state the fetch can produce — bound / unbound / pending /
// error / degraded-unavailable — and that the panel has NO loading state
// of its own: until the page-level hydration resolves, this panel is not
// rendered at all (that gap is a Playwright-track item, not a
// unit-testable state here).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, test, vi } from "vitest";

import { PortalPersonalCenterPanel } from "../../src/features/user-portal/profile/portal-personal-center-panel";
import type {
  PortalPersonalCenterProfile,
  PortalPersonalCenterSecurity
} from "../../src/features/user-portal/profile/portal-personal-center-panel";

const PROFILE: PortalPersonalCenterProfile = {
  authModeLabel: "密码登录",
  userRef: "user_001@example.test",
  displayName: "Yi",
  registeredAtLabel: "2026-01-15"
};

function security(overrides: Partial<PortalPersonalCenterSecurity> = {}): PortalPersonalCenterSecurity {
  return {
    authenticatorBound: false,
    authenticatorPending: false,
    passwordSet: true,
    onStartAuthenticatorEnrollment: vi.fn(async () => {}),
    onChangePassword: vi.fn(async () => {}),
    ...overrides
  };
}

function renderPanel(profile: PortalPersonalCenterProfile = PROFILE, sec = security()) {
  return render(<PortalPersonalCenterPanel locale="zh" profile={profile} security={sec} />);
}

afterEach(cleanup);

describe("profile / account & security panel states", () => {
  test("renders the profile facts (email, nickname, registered date, sign-in method)", () => {
    renderPanel();
    expect(screen.getByText("账户与安全")).toBeInTheDocument();
    // The email appears twice by design: the email row and the user-ID row.
    expect(screen.getAllByText("user_001@example.test")).toHaveLength(2);
    expect(screen.getByText("Yi")).toBeInTheDocument();
    expect(screen.getByText("2026-01-15")).toBeInTheDocument();
    expect(screen.getByText("密码登录")).toBeInTheDocument();
  });

  test("nickname falls back to 未设置 when displayName equals userRef", () => {
    renderPanel({ ...PROFILE, displayName: PROFILE.userRef });
    expect(screen.getByText("未设置")).toBeInTheDocument();
  });

  test("security: unbound authenticator shows 未绑定 and an enabled Bind now button", () => {
    renderPanel(PROFILE, security({ authenticatorBound: false }));
    expect(screen.getAllByText("未绑定").length).toBeGreaterThan(0);
    const button = screen.getByRole("button", { name: "立即绑定" });
    expect(button).toBeEnabled();
  });

  test("security: bound authenticator shows 已绑定 and the bind button is disabled", () => {
    renderPanel(PROFILE, security({ authenticatorBound: true }));
    expect(screen.getAllByText("已绑定").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "身份验证器已绑定" })).toBeDisabled();
  });

  test("security: pending enrollment disables the bind button", () => {
    renderPanel(PROFILE, security({ authenticatorPending: true }));
    expect(screen.getByRole("button", { name: "立即绑定" })).toBeDisabled();
  });

  test("security: enrollment error renders as an alert", () => {
    renderPanel(PROFILE, security({ authenticatorError: "绑定失败，请稍后重试。" }));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("绑定失败，请稍后重试。");
  });

  test("security: degraded read shows 暂不可用, never a false 未绑定 + live bind button (P1-04)", () => {
    const onStartAuthenticatorEnrollment = vi.fn(async () => {});
    renderPanel(PROFILE, security({ securityUnavailable: true, onStartAuthenticatorEnrollment }));
    expect(screen.getByText("安全状态暂不可用，请稍后重试。")).toBeInTheDocument();
    expect(screen.getAllByText("暂不可用").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "立即绑定" })).toBeNull();
    expect(screen.getByRole("button", { name: "暂不可用" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "暂不可用" }));
    expect(onStartAuthenticatorEnrollment).not.toHaveBeenCalled();
  });

  test("security: clicking Bind now calls onStartAuthenticatorEnrollment", () => {
    const onStartAuthenticatorEnrollment = vi.fn(async () => {});
    renderPanel(PROFILE, security({ onStartAuthenticatorEnrollment }));
    fireEvent.click(screen.getByRole("button", { name: "立即绑定" }));
    expect(onStartAuthenticatorEnrollment).toHaveBeenCalledTimes(1);
  });

  test("security: password set shows 已设置 and a change-password button", () => {
    renderPanel(PROFILE, security({ passwordSet: true }));
    expect(screen.getAllByText("已设置").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "修改密码" })).toBeInTheDocument();
  });

  test("security: no password sign-in shows 未使用密码登录", () => {
    renderPanel(PROFILE, security({ passwordSet: false, onChangePassword: undefined }));
    expect(screen.getAllByText("未使用密码登录").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "修改密码" })).toBeNull();
  });
});
