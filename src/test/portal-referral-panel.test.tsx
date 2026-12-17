import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { ReferralRewardsPanel } from "../features/user-portal/referrals/portal-referral-panel";
import { copyText } from "../shared/public/clipboard";
import { PortalReferralClientError } from "../features/user-portal/referrals/referral-client";

vi.mock("../shared/public/clipboard", () => ({ copyText: vi.fn(async () => true) }));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async () => "data:image/png;base64,cXJjb2Rl") } }));
const policy = { policyRef: "policy_test", version: 1, effectiveAt: "2026-09-01T00:00:00.000Z", rateBps: 1000, rounding: "floor" as const, attributionDays: 30, confirmationDays: 7 };
const profile = { eligible: true, linkPath: null as string | null, policy, attributionDays: 30 };
const performance = { registrations: 8, firstRechargeConversions: 2, creditedFirstRechargeCoins: 100, pendingRewardCoins: 7, availableRewardCoins: 3, reversedRewardCoins: 1, conversionRate: 0.25, reconciliationRequired: false };
const linkPath = `/r/${"a".repeat(32)}`;
function client() {
  return {
    getProfile: vi.fn(async () => profile),
    getPerformance: vi.fn(async () => performance),
    createLink: vi.fn(async () => ({ ...profile, linkPath })),
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); Reflect.deleteProperty(navigator, "share"); });

test("loads actual referral metrics and creates one reusable link only after a click", async () => {
  const api = client();
  render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" />);
  expect(screen.getByRole("status")).toHaveTextContent("正在加载推荐奖励");
  expect((await screen.findAllByText("8")).length).toBeGreaterThan(0);
  expect(screen.getAllByText("首次充值").length).toBeGreaterThan(0);
  expect(screen.queryByText("归因消费")).not.toBeInTheDocument();
  expect(api.createLink).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "生成推荐链接" }));
  expect(await screen.findByRole("textbox", { name: "专属邀请链接" })).toHaveValue(`https://flinkvpn.com${linkPath}`);
  fireEvent.click(screen.getByRole("button", { name: "复制邀请链接" }));
  expect(await screen.findByText("链接已复制")).toBeInTheDocument();
  expect(copyText).toHaveBeenCalledWith(`https://flinkvpn.com${linkPath}`);
  fireEvent.click(screen.getByRole("button", { name: "显示二维码" }));
  expect(await screen.findByRole("img", { name: "推荐链接二维码" })).toBeInTheDocument();
  expect(api.createLink).toHaveBeenCalledTimes(1);
});

test("unavailable source does not fabricate zero metrics or expose backend error text", async () => {
  const api = client();
  api.getProfile.mockRejectedValue(new Error("secret_internal_database_row"));
  render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("推荐奖励暂时无法加载");
  expect(screen.queryByText("secret_internal_database_row")).not.toBeInTheDocument();
  expect(screen.queryByText("8")).not.toBeInTheDocument();
  api.getProfile.mockResolvedValue(profile);
  fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
  expect((await screen.findAllByText("8")).length).toBeGreaterThan(0);
});

test("missing attribution window keeps creation disabled without inventing a window or rewards", async () => {
  const api = { ...client(), getProfile: vi.fn(async () => ({ ...profile, policy: null, attributionDays: null })) };
  render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" />);
  expect(await screen.findByText("推荐链接暂未开放。")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "生成推荐链接" })).toBeDisabled();
  expect(screen.queryByText(/10%/)).not.toBeInTheDocument();
  expect(screen.queryByText(/30 天/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Coins/)).not.toBeInTheDocument();
});

test.each(["zh", "en"] as const)("distribution-only %s renders genuine registrations and permits create/copy/QR without reward promises", async locale => {
  const distribution = { ...profile, policy: null, attributionDays: 14 };
  const api = {
    getProfile: vi.fn(async () => distribution),
    getPerformance: vi.fn(async () => ({ ...performance, reconciliationRequired: true })),
    createLink: vi.fn(async () => ({ ...distribution, linkPath })),
  };
  const zh = locale === "zh";
  render(<ReferralRewardsPanel locale={locale} referralClient={api} sessionRef="session_test" onOpenWallet={vi.fn()} />);
  expect((await screen.findAllByText("8")).length).toBeGreaterThan(0);
  expect(screen.getByText(zh ? "邀请好友注册，共享稳定高速的网络加速体验。" : "Invite friends to register and share fast, stable network acceleration.")).toBeInTheDocument();
  expect(screen.getByText(zh ? "奖励活动暂未开放。" : "The reward program is not open yet.")).toBeInTheDocument();
  expect(screen.getByText(zh ? "好友需在访问链接后 14 天内注册。" : "Friends must register within 14 days of visiting the link.")).toBeInTheDocument();
  expect(document.querySelectorAll("dd")).toHaveLength(1);
  expect(screen.queryByText(zh ? "首次充值" : "First recharges")).not.toBeInTheDocument();
  expect(screen.queryByText(/Coins|10%|25%/)).not.toBeInTheDocument();
  expect(screen.queryByText(zh ? "部分奖励正在核对，确认后将更新。" : "Some rewards are being reviewed and will update after confirmation.")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: zh ? "查看钱包明细" : "View Wallet activity" })).not.toBeInTheDocument();
  const generate = screen.getByRole("button", { name: zh ? "生成推荐链接" : "Create referral link" });
  expect(generate).toBeEnabled(); fireEvent.click(generate);
  expect(await screen.findByRole("textbox", { name: zh ? "专属邀请链接" : "Your invitation link" })).toHaveValue(`https://flinkvpn.com${linkPath}`);
  fireEvent.click(screen.getByRole("button", { name: zh ? "复制邀请链接" : "Copy invitation link" }));
  expect(await screen.findByText(zh ? "链接已复制" : "Link copied")).toBeInTheDocument();
  expect(copyText).toHaveBeenCalledWith(`https://flinkvpn.com${linkPath}`);
  fireEvent.click(screen.getByRole("button", { name: zh ? "显示二维码" : "Show QR code" }));
  expect(await screen.findByRole("img", { name: zh ? "推荐链接二维码" : "Referral link QR code" })).toBeInTheDocument();
  expect(api.createLink).toHaveBeenCalledTimes(1);
});

test("double clicks while creating never submit another mutation", async () => {
  const api = client();
  const pending = deferred<{ eligible: boolean; linkPath: string; policy: typeof policy; attributionDays: number }>();
  api.createLink.mockReturnValue(pending.promise);
  render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" />);
  const button = await screen.findByRole("button", { name: "生成推荐链接" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button); fireEvent.click(button);
  expect(api.createLink).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve({ ...profile, linkPath }));
});

test("changing cookie-session generation immediately removes the previous link and ignores late results", async () => {
  const api = client();
  const pending = deferred<typeof performance>();
  api.getProfile.mockResolvedValue({ ...profile, linkPath });
  const view = render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="portal_browser_session" sessionGeneration={1} />);
  await screen.findByRole("textbox", { name: "专属邀请链接" });
  api.getPerformance.mockReturnValue(pending.promise);
  view.rerender(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="portal_browser_session" sessionGeneration={2} />);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  view.unmount();
  await act(async () => pending.resolve(performance));
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});

test("copy failure gives a manual copy alternative without creating another link", async () => {
  vi.mocked(copyText).mockRejectedValueOnce(new Error("clipboard denied"));
  const api = client();
  api.getProfile.mockResolvedValue({ ...profile, linkPath });
  render(<ReferralRewardsPanel locale="en" referralClient={api} sessionRef="session_test" />);
  fireEvent.click(await screen.findByRole("button", { name: "Copy invitation link" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Copy failed. Select the link and copy it manually.");
  expect(api.createLink).not.toHaveBeenCalled();
});

test("an older refresh cannot overwrite a successfully generated link", async () => {
  const api = client();
  const oldProfile = deferred<typeof profile>();
  render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" />);
  await screen.findAllByText("8");
  api.getProfile.mockReturnValueOnce(oldProfile.promise);
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 6000);
  fireEvent.focus(window);
  await waitFor(() => expect(api.getProfile).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "生成推荐链接" }));
  await screen.findByRole("textbox", { name: "专属邀请链接" });
  await act(async () => oldProfile.resolve(profile));
  expect(screen.getByRole("textbox", { name: "专属邀请链接" })).toHaveValue(`https://flinkvpn.com${linkPath}`);
  now.mockRestore();
});

test("expired sessions clear referral data and notify the owning shell", async () => {
  const api = client();
  api.getProfile.mockRejectedValueOnce(new PortalReferralClientError("invalid_session", false));
  const onSessionInvalid = vi.fn();
  render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" onSessionInvalid={onSessionInvalid} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("登录已过期");
  expect(onSessionInvalid).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "重新加载" })).not.toBeInTheDocument();
});

test("a late create response cannot reveal a previous account link after switching accounts", async () => {
  const api = client();
  const pending = deferred<{ eligible: boolean; linkPath: string; policy: typeof policy; attributionDays: number }>();
  api.createLink.mockReturnValueOnce(pending.promise);
  const view = render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="portal_browser_session" sessionGeneration={1} />);
  await screen.findAllByText("8");
  fireEvent.click(screen.getByRole("button", { name: "生成推荐链接" }));
  view.rerender(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="portal_browser_session" sessionGeneration={2} />);
  await screen.findAllByText("8");
  await act(async () => pending.resolve({ ...profile, linkPath }));
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByText("推荐链接已生成，可复制分享。")).not.toBeInTheDocument();
});

test("system share lives inside the share modal and AbortError stays silent", async () => {
  const api = client();
  api.getProfile.mockResolvedValue({ ...profile, linkPath });
  const view = render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" />);
  await screen.findByRole("button", { name: "复制邀请链接" });
  fireEvent.click(screen.getByRole("button", { name: "分享" }));
  expect(await screen.findByRole("dialog", { name: "分享邀请链接" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "系统分享" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  const share = vi.fn(async () => { throw new DOMException("dismissed", "AbortError"); });
  Object.defineProperty(navigator, "share", { value: share, configurable: true });
  view.rerender(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" />);
  fireEvent.click(screen.getByRole("button", { name: "分享" }));
  fireEvent.click(await screen.findByRole("button", { name: "系统分享" }));
  await waitFor(() => expect(share).toHaveBeenCalledWith({
    title: "飞连 FLINK VPN · 稳定高速的网络加速服务",
    text: "我在用飞连 FLINK VPN，稳定、高速、安全的网络加速服务，多设备一键连接，推荐你也试试！通过我的链接注册：",
    url: `https://flinkvpn.com${linkPath}`,
  }));
  expect(screen.queryByText("分享失败，可复制链接分享。")).not.toBeInTheDocument();
});

test("renders the two-column invitation page from the live policy without fabricated records", async () => {
  const api = client();
  api.getProfile.mockResolvedValue({ ...profile, linkPath });
  render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" onOpenWallet={vi.fn()} />);
  await screen.findByRole("heading", { name: "专属邀请链接" });
  expect(screen.getByRole("heading", { name: "推荐邀请" })).toBeInTheDocument();
  expect(screen.queryByText("邀请好友，共享奖励")).not.toBeInTheDocument();
  expect(screen.queryByText("邀请奖励中心")).not.toBeInTheDocument();
  expect(screen.getAllByText("10%").length).toBeGreaterThan(0);
  expect(screen.getAllByText("有效注册").length).toBeGreaterThan(0);
  expect(screen.getAllByText("8").length).toBeGreaterThan(0);
  expect(screen.getAllByText("首次充值").length).toBeGreaterThan(0);
  expect(screen.getAllByText("2").length).toBeGreaterThan(0);
  expect(screen.getAllByText("转化率").length).toBeGreaterThan(0);
  expect(screen.getAllByText("25%").length).toBeGreaterThan(0);
  expect(screen.getAllByText("待确认奖励").length).toBeGreaterThan(0);
  expect(screen.getAllByText("7 Coins").length).toBeGreaterThan(0);
  expect(screen.getAllByText("可用奖励").length).toBeGreaterThan(0);
  expect(screen.getByText("3 Coins")).toBeInTheDocument();
  expect(screen.getByText("好友首充合计：100 Coins")).toBeInTheDocument();
  expect(screen.getByText("已撤销奖励：1 Coins")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "专属邀请链接" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "邀请记录" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByText("当前仅提供汇总数据，暂无逐条邀请明细。")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "奖励记录" }));
  expect(screen.getByText("当前仅提供汇总数据，暂无逐条奖励明细。")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "查看钱包明细" })).toBeInTheDocument();
  expect(screen.getByText("分享邀请链接")).toBeInTheDocument();
  expect(screen.getByText("好友注册")).toBeInTheDocument();
  expect(screen.getByText("获得 Coins 奖励")).toBeInTheDocument();
  expect(screen.getByText("奖励观察期为 7 天，通过核验后转为可用 Coins，不会立即到账。")).toBeInTheDocument();
  expect(screen.getByText("好友通过链接注册并完成首次充值，你可获得其充值 Coins 的 10% 作为奖励。")).toBeInTheDocument();
  expect(screen.getByText("好友需在访问链接后 30 天内注册。")).toBeInTheDocument();
  expect(screen.getByText("奖励观察期为 7 天，通过核验后转为可用 Coins。")).toBeInTheDocument();
  expect(screen.getByText("奖励仅限首次充值，不重复计算。")).toBeInTheDocument();
  expect(screen.getByText("退款可能撤销相应奖励。")).toBeInTheDocument();
  expect(screen.getByText("待确认奖励暂不可消费。")).toBeInTheDocument();
  const amount = screen.getByLabelText("好友首充金额（Coins）");
  expect(amount).toHaveValue(100);
  expect(screen.getByText("10 Coins")).toBeInTheDocument();
  fireEvent.change(amount, { target: { value: "250" } });
  expect(screen.getByText("25 Coins")).toBeInTheDocument();
  fireEvent.change(amount, { target: { value: "-5" } });
  expect(screen.getByRole("alert")).toHaveTextContent("请输入 0 至 1,000,000 之间的金额。");
  expect(screen.getByText("—")).toBeInTheDocument();
  fireEvent.change(amount, { target: { value: "" } });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByText("—")).toBeInTheDocument();
  expect(screen.getByText("仅为预估，奖励以好友实际首次充值结算为准。")).toBeInTheDocument();
});

test("QR modal shows a real QR image, saves it, copies the full link and locks scroll", async () => {
  const api = client();
  api.getProfile.mockResolvedValue({ ...profile, linkPath });
  render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" />);
  fireEvent.click(await screen.findByRole("button", { name: "显示二维码" }));
  expect(await screen.findByRole("dialog", { name: "推荐链接二维码" })).toBeInTheDocument();
  const img = await screen.findByRole("img", { name: "推荐链接二维码" });
  expect(img).toHaveAttribute("src", "data:image/png;base64,cXJjb2Rl");
  const save = screen.getByRole("link", { name: "保存二维码" });
  expect(save).toHaveAttribute("href", "data:image/png;base64,cXJjb2Rl");
  expect(save).toHaveAttribute("download", "flinkvpn-referral-qr.png");
  expect(document.body.style.overflow).toBe("hidden");
  fireEvent.click(screen.getByRole("button", { name: "复制链接" }));
  expect(await screen.findByText("链接已复制")).toBeInTheDocument();
  expect(copyText).toHaveBeenCalledWith(`https://flinkvpn.com${linkPath}`);
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(document.body.style.overflow).toBe("");
});

test("share modal switches to the QR code without a second popup", async () => {
  const api = client();
  api.getProfile.mockResolvedValue({ ...profile, linkPath });
  const share = vi.fn(async () => {});
  Object.defineProperty(navigator, "share", { value: share, configurable: true });
  render(<ReferralRewardsPanel locale="zh" referralClient={api} sessionRef="session_test" />);
  fireEvent.click(await screen.findByRole("button", { name: "分享" }));
  expect(await screen.findByRole("dialog", { name: "分享邀请链接" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "系统分享" }));
  await waitFor(() => expect(share).toHaveBeenCalledWith({
    title: "飞连 FLINK VPN · 稳定高速的网络加速服务",
    text: "我在用飞连 FLINK VPN，稳定、高速、安全的网络加速服务，多设备一键连接，推荐你也试试！通过我的链接注册：",
    url: `https://flinkvpn.com${linkPath}`,
  }));
  fireEvent.click(screen.getByRole("button", { name: "查看二维码" }));
  expect(await screen.findByRole("dialog", { name: "推荐链接二维码" })).toBeInTheDocument();
  expect(await screen.findByRole("img", { name: "推荐链接二维码" })).toBeInTheDocument();
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
});
