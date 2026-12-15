import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { PortalGiftcardPanel } from "../features/user-portal/giftcard/portal-giftcard-panel";
import {
  PortalGiftcardClientError,
  type PortalGiftcardRedemption,
} from "../features/user-portal/giftcard/giftcard-client";

const CODE = "A".repeat(32);

const coinsResult: PortalGiftcardRedemption = {
  redemptionRef: "gcr_test1",
  status: "credited",
  kind: "coins",
  title: "新春礼包",
  creditedAt: "2026-12-12T00:00:00.000Z",
  replayed: false,
  amountUnits: 500,
  coinsUsage: { issuedUnits: 500, availableUnits: 500, expiresAt: "2026-12-19T00:00:00.000Z" },
  subscriptionUsage: null,
  theme: { themeId: "tech-future", themeVersion: "v1", packagingId: "tech-hologram", isFallback: true },
};

afterEach(() => { cleanup(); vi.clearAllMocks(); });
// Captured-code flow: unboxing first (CSS fallback under jsdom),
// then the confirm step. Nothing redeems before confirm.
function openGiftBox() {
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  act(() => vi.advanceTimersByTime(1600));
  vi.useRealTimers();
}


test("prefilled code submits once, shows credited coins, clears the code", async () => {
  const redeem = vi.fn(async () => coinsResult);
  const onCodeConsumed = vi.fn();
  const onWalletMutation = vi.fn();
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem }}
      sessionRef="cognito_read_only"
      initialCode={CODE}
      onCodeConsumed={onCodeConsumed}
      onWalletMutation={onWalletMutation}
    />,
  );
  // Unboxing first; nothing is redeemed before the confirm step.
  expect(redeem).not.toHaveBeenCalled();
  openGiftBox();
  const input = screen.getByLabelText("礼品卡码");
  expect(input).toHaveValue(CODE);
  expect(redeem).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect(await screen.findByText(/500 Coins 已到账/)).toBeInTheDocument();
  expect(redeem).toHaveBeenCalledTimes(1);
  expect(redeem).toHaveBeenCalledWith(expect.objectContaining({ code: CODE }));
  expect(input).toHaveValue("");
  expect(onCodeConsumed).toHaveBeenCalledTimes(1);
  expect(onWalletMutation).toHaveBeenCalledTimes(1);
});

test("queued subscription shows the queue wording and window", async () => {
  const future = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const until = new Date(Date.now() + 60 * 86_400_000).toISOString();
  const redeem = vi.fn(async (): Promise<PortalGiftcardRedemption> => ({
    ...coinsResult,
    kind: "subscription",
    amountUnits: null,
    coinsUsage: null,
    subscriptionUsage: { plan: "monthly", status: "queued", validFrom: future, validUntil: until },
  }));
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem }}
      sessionRef="cognito_read_only"
      initialCode={CODE}
    />,
  );
  openGiftBox();
  // Two-step claim: nothing is redeemed until the confirm button.
  expect(redeem).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect(await screen.findByText("兑换成功，订阅已排队")).toBeInTheDocument();
  expect(screen.getByText(/将在现有套餐之后生效/)).toBeInTheDocument();
});

test("generic failure does not reveal card state and keeps the code for correction", async () => {
  const redeem = vi.fn(async () => {
    throw new PortalGiftcardClientError("invalid_code", false);
  });
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem }}
      sessionRef="cognito_read_only"
      initialCode={CODE}
    />,
  );
  openGiftBox();
  // Two-step claim: nothing is redeemed until the confirm button.
  expect(redeem).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("礼品卡码无效或已过期，请检查后重试。");
  expect(screen.getByLabelText("礼品卡码")).toHaveValue(CODE);
});

test("429 and 503 present distinct copy", async () => {
  const limited = vi.fn(async () => {
    throw new PortalGiftcardClientError("rate_limited", true, 60);
  });
  const { unmount } = render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem: limited }}
      sessionRef="cognito_read_only"
      initialCode={CODE}
    />,
  );
  openGiftBox();
  expect(limited).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/尝试次数过多，请约 60 秒后再试/);
  unmount();

  const gated = vi.fn(async () => {
    throw new PortalGiftcardClientError("not_enabled", false);
  });
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem: gated }}
      sessionRef="cognito_read_only"
      initialCode={CODE}
    />,
  );
  openGiftBox();
  expect(gated).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("兑换暂未开放，敬请期待。");
});

test("submit stays disabled until a well-formed code is entered", async () => {
  const redeem = vi.fn(async () => coinsResult);
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem }}
      sessionRef="cognito_read_only"
    />,
  );
  const button = screen.getByRole("button", { name: "立即兑换" });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("礼品卡码"), { target: { value: "short" } });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("礼品卡码"), { target: { value: CODE } });
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(redeem).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  await waitFor(() => expect(redeem).toHaveBeenCalledTimes(1));
});

test("backing out of the confirm step redeems nothing and keeps the code", async () => {
  const redeem = vi.fn(async () => coinsResult);
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem }}
      sessionRef="cognito_read_only"
      initialCode={CODE}
    />,
  );
  openGiftBox();
  expect(screen.getByText(/确认将这张礼品卡兑换到当前登录账号/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "返回修改" }));
  expect(redeem).not.toHaveBeenCalled();
  expect(screen.getByLabelText("礼品卡码")).toHaveValue(CODE);
  expect(screen.getByRole("button", { name: "立即兑换" })).toBeEnabled();
});

test("split layout shows guide, FAQ and support entry without redeeming", () => {
  const redeem = vi.fn(async () => coinsResult);
  const onOpenSupport = vi.fn();
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem }}
      sessionRef="cognito_read_only"
      onOpenSupport={onOpenSupport}
    />,
  );
  expect(screen.getByRole("heading", { name: "礼品卡兑换" })).toBeInTheDocument();
  expect(screen.getByText("兑换说明")).toBeInTheDocument();
  expect(screen.getByText("礼品卡类型")).toBeInTheDocument();
  expect(screen.getByText("订阅生效规则")).toBeInTheDocument();
  expect(screen.getByText("Coins 使用说明")).toBeInTheDocument();
  expect(screen.getByText("礼品卡可以兑换什么？")).toBeInTheDocument();
  expect(screen.getByText("兑换失败常见原因？")).toBeInTheDocument();
  // Typing never sends a request; only the redeem click + confirm does.
  fireEvent.change(screen.getByLabelText("礼品卡码"), { target: { value: CODE } });
  expect(redeem).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /前往支持中心/ }));
  expect(onOpenSupport).toHaveBeenCalledTimes(1);
  expect(redeem).not.toHaveBeenCalled();
});

test("surrounding spaces are trimmed before redeem", async () => {
  const redeem = vi.fn(async () => coinsResult);
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem }}
      sessionRef="cognito_read_only"
    />,
  );
  fireEvent.change(screen.getByLabelText("礼品卡码"), { target: { value: `  ${CODE}  ` } });
  fireEvent.click(screen.getByRole("button", { name: "立即兑换" }));
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect(await screen.findByText(/500 Coins 已到账/)).toBeInTheDocument();
  expect(redeem).toHaveBeenCalledWith(expect.objectContaining({ code: CODE }));
});

test("credited claim reports arrival summary and offers overview jump", async () => {
  const redeem = vi.fn(async () => coinsResult);
  const onCredited = vi.fn();
  const onOpenOverview = vi.fn();
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem }}
      sessionRef="cognito_read_only"
      initialCode={CODE}
      onCredited={onCredited}
      onOpenOverview={onOpenOverview}
    />,
  );
  openGiftBox();
  expect(redeem).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect(await screen.findByText(/500 Coins 已到账/)).toBeInTheDocument();
  expect(onCredited).toHaveBeenCalledTimes(1);
  expect(onCredited.mock.calls[0][0]).toContain("500 Coins 已到账");
  fireEvent.click(screen.getByRole("button", { name: "查看概览" }));
  expect(onOpenOverview).toHaveBeenCalledTimes(1);
});

test("gift-by-email: optional email sends claim link, unconfigured is honest", async () => {
  const redeem = vi.fn(async () => coinsResult);
  const giftEmail = vi.fn(async () => {
    throw new PortalGiftcardClientError("email_not_configured", false);
  });
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem, giftEmail }}
      sessionRef="cognito_read_only"
    />,
  );
  // Optional-delivery semantics are stated up front.
  expect(screen.getByText(/邮箱只是投递方式/)).toBeInTheDocument();
  expect(screen.getByText(/不必用该邮箱注册/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("礼品卡码"), { target: { value: CODE } });
  fireEvent.change(screen.getByLabelText("朋友邮箱"),
    { target: { value: "friend@example.com" } });
  fireEvent.change(screen.getByLabelText(/留言/), { target: { value: "生日快乐" } });
  fireEvent.click(screen.getByRole("button", { name: "发送领取邮件" }));
  expect(await screen.findByText(/邮件赠送暂未开通/)).toBeInTheDocument();
  expect(screen.getByText(/邮件没有发出/)).toBeInTheDocument();
  expect(giftEmail).toHaveBeenCalledWith(expect.objectContaining({
    code: CODE, email: "friend@example.com", message: "生日快乐",
  }));
  expect(redeem).not.toHaveBeenCalled();
});

test("gift-by-email: sent state confirms without redeeming", async () => {
  const redeem = vi.fn(async () => coinsResult);
  const giftEmail = vi.fn(async () => ({ sent: true as const }));
  render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem, giftEmail }}
      sessionRef="cognito_read_only"
    />,
  );
  fireEvent.change(screen.getByLabelText("礼品卡码"), { target: { value: CODE } });
  fireEvent.change(screen.getByLabelText("朋友邮箱"),
    { target: { value: "friend@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "发送领取邮件" }));
  expect(await screen.findByText(/领取邮件已发送/)).toBeInTheDocument();
  expect(redeem).not.toHaveBeenCalled();
});
