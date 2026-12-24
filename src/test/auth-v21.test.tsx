import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { UserRegistrationPage } from "../features/user-portal/user-registration-page";
import { createLocalUserPortalClient } from "../features/user-portal/user-portal-preview-client";

beforeEach(() => {
  window.localStorage.setItem("gccwebos-site-locale", "zh");
  window.history.replaceState(null, "", "/web/register/");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("FlinkVPN user-center V2.1 registration", () => {
  test("renders the three steps with the agreement unchecked by default", () => {
    render(<UserRegistrationPage portalClient={createLocalUserPortalClient()} />);

    expect(screen.getByRole("heading", { name: "创建账户" })).toBeInTheDocument();
    expect(screen.getByText("填写信息")).toBeInTheDocument();
    expect(screen.getByText("验证邮箱")).toBeInTheDocument();
    expect(screen.getByText("完成")).toBeInTheDocument();
    expect(screen.getByText(/至少 8 位，包含大写字母、数字和符号/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /发送邮箱验证码/ })).toBeInTheDocument();

    const agreement = screen.getByRole("checkbox", { name: /我已阅读并同意/ });
    expect(agreement).not.toBeChecked();
  });

  test("terms and privacy links open the site legal pages, not the homepage", () => {
    render(<UserRegistrationPage portalClient={createLocalUserPortalClient()} />);

    // Agreement links and footer links share the same destinations.
    for (const link of screen.getAllByRole("link", { name: /服务条款/ })) {
      expect(link).toHaveAttribute("href", "https://flinkvpn.com/terms");
    }
    for (const link of screen.getAllByRole("link", { name: /隐私政策/ })) {
      expect(link).toHaveAttribute("href", "https://flinkvpn.com/privacy");
    }

    // Agreement links use a single 《…》 pair, never a doubled bracket.
    expect(screen.getByRole("link", { name: "《服务条款》" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "《隐私政策》" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /《《|》》/ })).toBeNull();

    // Empty form: the send-code button stays disabled (solid-brand
    // styling is CSS-only; the disabled semantics must not change).
    expect(screen.getByRole("button", { name: /发送邮箱验证码/ })).toBeDisabled();
  });

  test("blocks sending the code until the agreement is actively checked", async () => {
    const client = createLocalUserPortalClient();
    const requestCode = vi.spyOn(client, "requestRegistrationEmailVerification");
    render(<UserRegistrationPage portalClient={client} />);

    fireEvent.change(screen.getByLabelText("电子邮箱"), {
      target: { value: "v21@example.com" }
    });
    fireEvent.change(screen.getByLabelText("设置密码"), {
      target: { value: "Password1!" }
    });
    fireEvent.change(screen.getByLabelText("确认密码"), {
      target: { value: "Password1!" }
    });
    fireEvent.click(screen.getByRole("button", { name: /发送邮箱验证码/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "请先同意服务条款和隐私政策。"
    );
    expect(requestCode).not.toHaveBeenCalled();
  });

  test("verify step accepts a pasted six-digit code and can go back to edit the email", async () => {
    render(<UserRegistrationPage portalClient={createLocalUserPortalClient()} />);

    fireEvent.change(screen.getByLabelText("电子邮箱"), {
      target: { value: "v21@example.com" }
    });
    fireEvent.change(screen.getByLabelText("设置密码"), {
      target: { value: "Password1!" }
    });
    fireEvent.change(screen.getByLabelText("确认密码"), {
      target: { value: "Password1!" }
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /我已阅读并同意/ }));
    fireEvent.click(screen.getByRole("button", { name: /发送邮箱验证码/ }));

    expect(await screen.findByRole("heading", { name: "验证邮箱" })).toBeInTheDocument();
    expect(screen.getByText(/验证码已发送至/)).toBeInTheDocument();
    expect(screen.getByText(/有效期剩余/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重新发送" })).toBeInTheDocument();

    const codeInput = screen.getByLabelText("邮箱验证码");
    expect(codeInput).toHaveAttribute("autocomplete", "one-time-code");
    fireEvent.paste(codeInput, {
      clipboardData: { getData: () => "12 34-56" }
    });
    expect(codeInput).toHaveValue("123456");
    expect(screen.getByRole("button", { name: /完成注册/ })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: /返回修改邮箱/ }));
    expect(await screen.findByRole("heading", { name: "创建账户" })).toBeInTheDocument();
    expect(screen.getByLabelText("电子邮箱")).toHaveValue("v21@example.com");
  });

  test("registration shows the consent panel before submit; footer entry reopens it", async () => {
    const panel = vi.fn((props: { openSignal?: number; surface?: string }) => (
      <div data-testid="consent-panel" data-signal={props.openSignal} data-surface={props.surface} />
    ));
    render(
      <UserRegistrationPage
        portalClient={createLocalUserPortalClient()}
        AdsConsentPanel={panel}
      />
    );

    // Advanced Consent Mode: the prompt is mounted up front on the
    // registration page (before any submit), not hidden behind the
    // footer entry. Signal 0 = automatic first prompt.
    const mounted = screen.getByTestId("consent-panel");
    expect(mounted).toHaveAttribute("data-surface", "site");
    expect(Number(mounted.getAttribute("data-signal"))).toBe(0);
    expect(screen.getByRole("button", { name: /发送邮箱验证码/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "广告统计设置" }));
    expect(Number(screen.getByTestId("consent-panel").getAttribute("data-signal")))
      .toBeGreaterThan(0);
  });
});
