import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PortalSetupWizard } from "../features/user-portal/guide/portal-setup-wizard";

vi.mock("qrcode", () => ({
  default: { toDataURL: vi.fn(async () => "data:image/png;base64,cXJjb2Rl") },
}));

const SUB_URL = "https://example.com/sub/mock-token-0123456789abcdef0123456789abcdef";

function props(overrides: Partial<Parameters<typeof PortalSetupWizard>[0]> = {}) {
  return {
    locale: "zh" as const,
    intentSeq: 0,
    hasSetupAccess: true,
    subscriptionActive: true,
    pending: false,
    actionError: "",
    revealOrCreateSubscriptionLink: vi.fn(async () => SUB_URL),
    rereadSubscriptionLink: vi.fn(async () => SUB_URL),
    onBackToGuide: vi.fn(),
    onOpenMarketplace: vi.fn(),
    onStartUsing: vi.fn(),
    onViewPlatformGuide: vi.fn(),
    onOpenSupport: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  window.sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

test("wizard: five steps gate on real conditions, full flow to completion", async () => {
  const p = props();
  render(<PortalSetupWizard {...p} />);
  expect(screen.getByRole("heading", { name: "配置向导" })).toBeInTheDocument();
  expect(screen.getByText(/按照以下 5 个步骤/)).toBeInTheDocument();
  for (const name of ["选择平台", "下载与安装", "导入订阅", "连接测试", "完成配置"]) {
    expect(screen.getAllByText(name).length).toBeGreaterThan(0);
  }
  // Step 1: nothing preselected, next disabled until a platform is chosen.
  const next = () => screen.getByRole("button", { name: /下一步/ });
  expect(next()).toBeDisabled();
  fireEvent.click(screen.getByRole("radio", { name: /Windows/ }));
  expect(next()).toBeEnabled();
  fireEvent.click(next());

  // Step 2: real clients for Windows, recommended first, real download href.
  expect(screen.getAllByText("Clash Verge Rev").length).toBeGreaterThan(0);
  expect(screen.getByText("Hiddify")).toBeInTheDocument();
  expect(screen.getByText("推荐")).toBeInTheDocument();
  const downloads = screen.getAllByRole("link", { name: /发布版/ });
  expect(downloads[0]).toHaveAttribute(
    "href", "https://github.com/clash-verge-rev/clash-verge-rev/releases");
  // Clicking download alone does not complete the step.
  expect(next()).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /Clash Verge Rev/ }));
  expect(next()).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/我已完成安装/));
  expect(next()).toBeEnabled();
  fireEvent.click(next());

  // Step 3: real subscription fetched, truncated display, QR, import steps.
  await waitFor(() => expect(p.revealOrCreateSubscriptionLink).toHaveBeenCalled());
  expect(await screen.findByAltText("订阅二维码")).toBeInTheDocument();
  expect(document.body.textContent).not.toContain(SUB_URL);
  expect(screen.getByText(/左侧导航「订阅」/)).toBeInTheDocument();
  expect(next()).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/我已在客户端完成导入/));
  expect(next()).toBeEnabled();
  fireEvent.click(next());

  // Step 4: honest test items; user confirmation is not system success.
  expect(screen.getByText(/暂无法检测（浏览器无法读取客户端节点状态/)).toBeInTheDocument();
  expect(next()).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "开始连接测试" }));
  await waitFor(() => expect(screen.getByText(/订阅可用（服务端验证）/)).toBeInTheDocument());
  expect(screen.getByText(/本机浏览器可访问本站/)).toBeInTheDocument();
  expect(next()).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/我已在客户端连接（用户确认/));
  expect(next()).toBeEnabled();
  fireEvent.click(next());

  // Step 5: completion with honest labels + three exits.
  expect(screen.getByText("恭喜，已完成配置")).toBeInTheDocument();
  expect(screen.getAllByText(/用户已确认/).length).toBeGreaterThan(0);
  expect(screen.getByText("配置摘要")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "开始使用" }));
  expect(p.onStartUsing).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "查看平台指南" }));
  expect(p.onViewPlatformGuide).toHaveBeenCalledWith("windows");
});

test("wizard: changing platform resets incompatible client/install state", async () => {
  render(<PortalSetupWizard {...props()} />);
  fireEvent.click(screen.getByRole("radio", { name: /Windows/ }));
  fireEvent.click(screen.getByRole("button", { name: /下一步/ }));
  fireEvent.click(screen.getByRole("button", { name: /Clash Verge Rev/ }));
  fireEvent.click(screen.getByLabelText(/我已完成安装/));
  expect(screen.getByRole("button", { name: /下一步/ })).toBeEnabled();
  // Back to step 1 via progress, switch to Android: state resets.
  fireEvent.click(screen.getByRole("button", { name: /选择平台/ }));
  fireEvent.click(screen.getByRole("radio", { name: /Android/ }));
  fireEvent.click(screen.getByRole("button", { name: /下一步/ }));
  expect(screen.getAllByText("Clash Mi").length).toBeGreaterThan(0);
  expect(screen.queryByText("Clash Verge Rev")).toBeNull();
  expect(screen.getByRole("button", { name: /下一步/ })).toBeDisabled();
});

test("wizard: no subscription offers marketplace and blocks import step", async () => {
  const p = props({ hasSetupAccess: false, subscriptionActive: false });
  render(<PortalSetupWizard {...p} />);
  fireEvent.click(screen.getByRole("radio", { name: /iOS/ }));
  fireEvent.click(screen.getByRole("button", { name: /下一步/ }));
  fireEvent.click(screen.getByRole("button", { name: /Clash Mi/ }));
  fireEvent.click(screen.getByLabelText(/我已完成安装/));
  fireEvent.click(screen.getByRole("button", { name: /下一步/ }));
  expect(await screen.findByText(/没有可用订阅/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "前往套餐商城" }));
  expect(p.onOpenMarketplace).toHaveBeenCalled();
  expect(screen.getByRole("button", { name: /下一步/ })).toBeDisabled();
  expect(p.revealOrCreateSubscriptionLink).not.toHaveBeenCalled();
});

test("wizard: progress persists without the subscription token", async () => {
  render(<PortalSetupWizard {...props()} />);
  fireEvent.click(screen.getByRole("radio", { name: /macOS/ }));
  fireEvent.click(screen.getByRole("button", { name: /下一步/ }));
  const stored = window.sessionStorage.getItem("portal-setup-wizard-progress-v1") ?? "";
  expect(stored).toContain("macos");
  expect(stored).not.toContain("mock-token");
});
