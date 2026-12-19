import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { PortalGiftcardMall } from "../features/user-portal/giftcard/portal-giftcard-mall";
import {
  GIFTCARD_MALL_APPEARANCES,
  giftcardMallCategoryOf,
  giftcardMallDisplayName,
  giftcardMallFriendBenefit,
  giftcardMallProductAppearance,
  giftcardMallProductOf,
  giftcardMallTrafficLabel,
} from "../features/user-portal/giftcard/giftcard-mall-model";
import type { PortalCoinOffer } from "../features/user-portal/commerce/api-contract";
import { PortalGiftcardClientError } from "../features/user-portal/giftcard/giftcard-client";

afterEach(() => {
  cleanup(); vi.clearAllMocks();
  document.cookie = "gccwebos-ad-user-data-consent-v1=; Path=/; Max-Age=0";
  window.sessionStorage.clear();
  delete (window as unknown as Record<string, unknown>).dataLayer;
  delete (window as unknown as Record<string, unknown>).gtag;
});

function planOffer(days: number, gb: number, coins: number): PortalCoinOffer {
  return {
    offerRef: `offer_${days}_${gb}`,
    offerVersionRef: `offer_${days}_${gb}_v1`,
    category: "plan",
    title: { zh: `${gb}GB ${days}天套餐`, en: `${gb}GB ${days}d plan` },
    summary: { zh: "服务端套餐说明", en: "Server summary" },
    importantNotices: { zh: [], en: [] },
    baseCoinUnits: coins,
    referencePrice: { currency: "CNY", amountMinor: coins * 100 },
    acceptedCoinTypes: ["paid_coins"],
    delivery: {
      kind: "subscription_plan", durationDays: days, monthlyTrafficGb: gb,
      trafficGb: null, neverExpires: false, discountBasisPoints: 0,
    },
  };
}

test("model: categories and projection come from the catalog offer", () => {
  expect(giftcardMallCategoryOf(planOffer(30, 100, 30))).toBe("month");
  expect(giftcardMallCategoryOf(planOffer(90, 100, 80))).toBe("quarter");
  expect(giftcardMallCategoryOf(planOffer(365, 200, 200))).toBe("year");
  const product = giftcardMallProductOf(planOffer(30, 100, 24));
  expect(product.priceCoins).toBe(24);
  expect(product.trafficGb).toBe(100);
  expect(GIFTCARD_MALL_APPEARANCES).toHaveLength(6);
  // R2: dynamic 「50GB 月度礼品卡」 naming, no duplicated validity line.
  expect(giftcardMallDisplayName(giftcardMallProductOf(planOffer(30, 50, 24)), true))
    .toBe("50GB 月度礼品卡");
  expect(giftcardMallDisplayName(giftcardMallProductOf(planOffer(365, 200, 200)), true))
    .toBe("200GB 年度礼品卡");
  expect(giftcardMallFriendBenefit(product, true)).toBe("100GB/月 · 月度套餐");
  // Nova source headline layout: 「月卡 50GB·30天」; multi-month
  // plans state the monthly quota so it is never read as a total.
  expect(giftcardMallTrafficLabel(giftcardMallProductOf(planOffer(30, 50, 20)), true))
    .toBe("月卡 50GB·30天");
  expect(giftcardMallTrafficLabel(giftcardMallProductOf(planOffer(30, 100, 30)), true))
    .toBe("月卡 100GB·30天");
  expect(giftcardMallTrafficLabel(giftcardMallProductOf(planOffer(365, 200, 200)), true))
    .toBe("年卡 200GB/月·365天");
  expect(giftcardMallTrafficLabel(giftcardMallProductOf(planOffer(30, 50, 20)), false))
    .toBe("Monthly 50GB · 30 days");
  // Only the three backend-registered appearances carry a snapshot id.
  expect(GIFTCARD_MALL_APPEARANCES.filter((item) => item.snapshotThemeId)
    .map((item) => item.snapshotThemeId))
    .toEqual(["tech-future", "cute-flink", "black-gold"]);
  expect(GIFTCARD_MALL_APPEARANCES.map((item) => item.nameZh)).toEqual([
    "科技未来", "场景氛围", "萌趣猫咪", "经典礼盒", "全息科技", "节日限定",
  ]);
  for (const item of GIFTCARD_MALL_APPEARANCES) {
    // Actual full card faces (landscape), never a zoomed crop.
    expect(item.art).toMatch(/^\/assets\/(gift-experience|giftcard-themes)\/card-.+\.webp$|^\/assets\/giftcard-themes\/scene-city-card\.webp$/);
  }
  // Mall grid faces cycle the four actual design cards, distinct.
  expect([0, 1, 2, 3].map((i) => giftcardMallProductAppearance(i).art)).toEqual([
    "/assets/giftcard-themes/card-tech-mall.webp",
    "/assets/giftcard-themes/card-pink-mall.webp",
    "/assets/giftcard-themes/card-gold-mall.webp",
    "/assets/giftcard-themes/card-scene-mall.webp",
  ]);
});

test("mall: catalog products, no invented reward ratios, single-page editor, wired confirm", async () => {
  const listOffers = vi.fn(async () => [planOffer(30, 100, 30), planOffer(365, 200, 200)]);
  const purchase = vi.fn(async () => ({
    purchaseRef: "gcp_1", offerRef: "offer_30_100", priceCoins: 30,
    code: "A".repeat(32), claimEndAt: "2027-03-14T00:00:00.000Z",
    themeId: "black-gold", status: "pending", replayed: false,
  }));
  render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem: vi.fn(), purchase }}
      commerceClient={{ listOffers }} sessionRef="cognito_read_only" />,
  );
  expect(screen.getByRole("heading", { name: "礼品卡商城" })).toBeInTheDocument();
  expect(screen.getByText("购买优惠礼品卡赠送他人")).toBeInTheDocument();
  // No server reward config -> no discount/reward units and no
  // internal 待接入 placeholder reaches users (Yi 2026-12-18).
  expect(screen.getByText("购买礼品卡 · 赠好友")).toBeInTheDocument();
  expect(screen.queryByText("赠礼折扣")).not.toBeInTheDocument();
  expect(screen.queryByText("购买者奖励")).not.toBeInTheDocument();
  expect(screen.queryByText("待接入")).not.toBeInTheDocument();
  expect(screen.getByText("所赠套餐权益")).toBeInTheDocument();
  expect(screen.getByText("90 天内领取")).toBeInTheDocument();
  expect(screen.queryByText("选择包装")).not.toBeInTheDocument();
  expect(await screen.findByRole("button", { name: /赠送礼品卡 100GB 月度礼品卡/ })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "100GB 月度礼品卡" })).not.toBeInTheDocument();
  // Each product card shows its own actual card face, not one shared
  // appearance for the whole grid.
  const faceSrcs = [...document.querySelectorAll(".portal-giftmall__card .portal-giftmall__face img")]
    .map((img) => img.getAttribute("src"));
  expect(faceSrcs).toEqual([
    "/assets/giftcard-themes/card-tech-mall.webp",
    "/assets/giftcard-themes/card-pink-mall.webp",
  ]);
  expect(screen.getByText("30", { selector: ".portal-giftmall__price strong" })).toBeInTheDocument();
  // Source-spec faces: headline + theme slogan, no mask overlay.
  expect(screen.getByText("月卡 100GB·30天")).toBeInTheDocument();
  expect(screen.getByText("高速·安全·全球畅连")).toBeInTheDocument();
  expect(document.querySelector(".portal-giftmall__face-shade")).toBeNull();
  // Below the card face only price + buy button: no duplicate
  // benefit/reward copy (that detail lives in the purchase drawer).
  expect(screen.queryByText("好友获得")).not.toBeInTheDocument();
  expect(screen.queryByText("你的预计奖励")).not.toBeInTheDocument();
  expect(screen.queryByText(/待接入（奖励规则未配置）/)).not.toBeInTheDocument();
  // No server reward config -> no 8折/100%/50% claims anywhere.
  expect(screen.queryByText(/100%/)).not.toBeInTheDocument();
  expect(screen.queryByText(/8折/)).not.toBeInTheDocument();
  expect(screen.getByText(/好友领取后获得所赠套餐权益/)).toBeInTheDocument();
  expect(screen.getByText(/仅限赠送其他账户，本人不可兑换/)).toBeInTheDocument();

  // No duplicate appearance section on the mall page: appearance
  // choice lives only in the purchase drawer (step 1).
  expect(screen.queryByRole("heading", { name: "礼品卡外观" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /外观预览/ })).not.toBeInTheDocument();

  fireEvent.click(screen.getAllByRole("button", { name: /赠送礼品卡/ })[0]);
  const drawer = screen.getByRole("dialog", { name: "赠送礼品卡" });
  expect(drawer).toBeInTheDocument();
  expect(within(drawer).getByText("填写赠送信息并确认支付")).toBeInTheDocument();
  expect(within(drawer).getByText("应付金额")).toBeInTheDocument();
  expect(within(drawer).getByText("30 Coins")).toBeInTheDocument();
  expect(within(drawer).queryByRole("button", { name: "下一步" })).not.toBeInTheDocument();
  expect(within(drawer).queryByRole("button", { name: "上一步" })).not.toBeInTheDocument();
  // Only backend-registered themes are offered in the editor.
  for (const name of ["科技未来", "萌趣猫咪", "经典礼盒"]) {
    expect(within(drawer).getByRole("button", { name })).toBeInTheDocument();
  }
  expect(within(drawer).queryByRole("button", { name: /节日限定/ })).not.toBeInTheDocument();
  fireEvent.click(within(drawer).getByRole("button", { name: "经典礼盒" }));
  expect(within(drawer).getByRole("button", { name: "预览动态开箱效果" })).toBeEnabled();
  // Plan pills switch product + amount on the same page.
  fireEvent.click(within(drawer).getByRole("button", { name: "200GB/月" }));
  expect(within(drawer).getByText("200 Coins")).toBeInTheDocument();
  fireEvent.click(within(drawer).getByRole("button", { name: "100GB/月" }));
  expect(within(drawer).getByText("30 Coins")).toBeInTheDocument();
  // Terms carry the paid-only / other-account / 90-day rules.
  expect(within(drawer).getByText(/已购 Coins（Paid）余额中扣除/)).toBeInTheDocument();
  expect(within(drawer).getByText(/赠送 Coins 和奖励 Coins 不可用于购买礼品卡/)).toBeInTheDocument();
  expect(within(drawer).getByText(/当前账户不可领取/)).toBeInTheDocument();
  expect(within(drawer).getByRole("button", { name: "确认支付" })).toBeEnabled();
  expect(purchase).not.toHaveBeenCalled();
});

test("mall: in-flight catalog request is deduped per client+session", async () => {
  let resolveOffers: (offers: PortalCoinOffer[]) => void = () => {};
  const listOffers = vi.fn(() => new Promise<PortalCoinOffer[]>((resolve) => {
    resolveOffers = resolve;
  }));
  const client = { listOffers };
  const first = render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem: vi.fn() }}
      commerceClient={client} sessionRef="cognito_read_only" />,
  );
  const second = render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem: vi.fn() }}
      commerceClient={client} sessionRef="cognito_read_only" />,
  );
  expect(listOffers).toHaveBeenCalledTimes(1);
  // Skeleton geometry stands in for cards while loading.
  expect(first.container.querySelectorAll(".portal-giftmall__card--skeleton")).toHaveLength(3);
  resolveOffers([planOffer(30, 50, 24)]);
  await waitFor(() => {
    expect(screen.getAllByRole("button", { name: /赠送礼品卡 50GB 月度礼品卡/ })).toHaveLength(2);
  });
  first.unmount();
  second.unmount();
});

test("mall: no catalog -> honest empty state, no sample products", async () => {
  render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem: vi.fn() }}
      commerceClient={null} sessionRef="cognito_read_only" />,
  );
  expect(await screen.findByText(/暂无可赠送的商品/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /赠送礼品卡/ })).not.toBeInTheDocument();
});

test("redeem tab keeps the existing redemption panel; captured code lands there", async () => {
  const redeem = vi.fn();
  render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem }}
      commerceClient={{ listOffers: vi.fn(async () => []) }}
      sessionRef="cognito_read_only" initialCode={"A".repeat(32)} />,
  );
  // Captured code lands straight on confirm; no unbox, nothing redeemed.
  expect(document.querySelector(".gift-experience")).toBeNull();
  expect(screen.getByRole("button", { name: "确认兑换" })).toBeInTheDocument();
  expect(redeem).not.toHaveBeenCalled();
});

test("my gifts: unwired client keeps the explicit not-connected note, no numbers", () => {
  render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem: vi.fn() }}
      commerceClient={{ listOffers: vi.fn(async () => []) }}
      sessionRef="cognito_read_only" />,
  );
  fireEvent.click(screen.getByRole("tab", { name: "我的赠礼" }));
  expect(screen.getByText(/我的赠礼记录接口尚未接入/)).toBeInTheDocument();
  expect(screen.getAllByText("—")).toHaveLength(3);
  // No cumulative-rewards placeholder stat.
  expect(screen.queryByText("累计奖励")).not.toBeInTheDocument();
  expect(screen.queryByText("待接入")).not.toBeInTheDocument();
});

async function openConfirmDrawer() {
  fireEvent.click(await screen.findByRole("button", { name: /赠送礼品卡/ }));
  return screen.getByRole("dialog", { name: "赠送礼品卡" });
}

test("purchase success shows claim link + copy, charges once under double click", async () => {
  document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
  let resolvePurchase: (value: never) => void = () => {};
  const purchase = vi.fn(() => new Promise((resolve) => {
    resolvePurchase = resolve as never;
  }));
  const onWalletMutation = vi.fn();
  render(
    <PortalGiftcardMall locale="zh"
      giftcardClient={{ redeem: vi.fn(), purchase: purchase as never }}
      commerceClient={{ listOffers: vi.fn(async () => [planOffer(30, 100, 30)]) }}
      sessionRef="cognito_read_only" onWalletMutation={onWalletMutation} />,
  );
  const drawer = await openConfirmDrawer();
  const confirm = within(drawer).getByRole("button", { name: /确认支付/ });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(purchase).toHaveBeenCalledTimes(1);
  expect(purchase).toHaveBeenCalledWith(expect.objectContaining({
    sessionRef: "cognito_read_only",
    offerRef: "offer_30_100",
    themeId: "tech-future",
    idempotencyKey: expect.stringMatching(/^giftcard-purchase-/),
  }));
  expect(within(drawer).getByRole("button", { name: /支付处理中/ })).toBeDisabled();
  resolvePurchase({
    purchaseRef: "gcp_1", offerRef: "offer_30_100", priceCoins: 30,
    code: "A".repeat(32), claimEndAt: "2027-03-14T00:00:00.000Z",
    themeId: "tech-future", status: "pending", replayed: false,
  } as never);
  expect(await within(drawer).findByText(/购买成功，已扣除 30 已购 Coins/)).toBeInTheDocument();
  const link = within(drawer).getByLabelText("领取链接") as HTMLInputElement;
  expect(link.value).toContain(`/#portal=redeem&code=${"A".repeat(32)}`);
  expect(within(drawer).getByRole("button", { name: /复制领取链接/ })).toBeInTheDocument();
  expect(within(drawer).getByText(/领取截止/)).toBeInTheDocument();
  expect(onWalletMutation).toHaveBeenCalledTimes(1);
  // Only the standalone gift_card_purchase observation event fired,
  // carrying the Coins price as CNY and never the claim code. It
  // must NOT fire the Ads Purchase conversion: these Coins were
  // already counted at wallet recharge, so a Purchase here would
  // double-count them.
  const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
  const observed = layer.filter((e) => e[0] === "event" && e[1] === "gift_card_purchase");
  expect(observed).toHaveLength(1);
  expect(observed[0][2]).toMatchObject({
    transaction_id: "gcp_1", value: 30, currency: "CNY",
  });
  expect(observed[0][2]).not.toHaveProperty("send_to");
  expect(layer.filter((e) => e[0] === "event" && e[1] === "conversion")).toHaveLength(0);
  expect(JSON.stringify(layer)).not.toContain("vR9_CODj6IgdEIaX8utE");
  expect(JSON.stringify(layer)).not.toContain("A".repeat(32));
});

test("editor offers only registered themes; no self-gift or schedule fakes", async () => {
  const purchase = vi.fn();
  render(
    <PortalGiftcardMall locale="zh"
      giftcardClient={{ redeem: vi.fn(), purchase }}
      commerceClient={{ listOffers: vi.fn(async () => [planOffer(30, 100, 30)]) }}
      sessionRef="cognito_read_only" />,
  );
  fireEvent.click(await screen.findByRole("button", { name: /赠送礼品卡/ }));
  const drawer = screen.getByRole("dialog", { name: "赠送礼品卡" });
  expect(within(drawer).queryByText(/待接入/)).not.toBeInTheDocument();
  expect(within(drawer).queryByRole("button", { name: /赠送自己/ })).not.toBeInTheDocument();
  expect(within(drawer).queryByRole("button", { name: /预约发送/ })).not.toBeInTheDocument();
  expect(within(drawer).getByRole("button", { name: /立即发送/ })).toBeInTheDocument();
  expect(purchase).not.toHaveBeenCalled();
});

test("insufficient paid coins errors honestly, offers top-up, retry reuses the key", async () => {
  const purchase = vi.fn(async (_input: { idempotencyKey?: string }) => {
    throw new PortalGiftcardClientError("insufficient_paid_coins", false);
  });
  const onOpenWallet = vi.fn();
  render(
    <PortalGiftcardMall locale="zh"
      giftcardClient={{ redeem: vi.fn(), purchase }}
      commerceClient={{ listOffers: vi.fn(async () => [planOffer(30, 100, 30)]) }}
      sessionRef="cognito_read_only" onOpenWallet={onOpenWallet} />,
  );
  const drawer = await openConfirmDrawer();
  fireEvent.click(within(drawer).getByRole("button", { name: /确认支付/ }));
  expect(await within(drawer).findByText(/已购 Coins 余额不足，未扣费/)).toBeInTheDocument();
  fireEvent.click(within(drawer).getByRole("button", { name: /确认支付/ }));
  await waitFor(() => expect(purchase).toHaveBeenCalledTimes(2));
  const keys = purchase.mock.calls.map((call) => call[0].idempotencyKey);
  expect(keys[0]).toBe(keys[1]);
  fireEvent.click(within(drawer).getByRole("button", { name: "去充值" }));
  expect(onOpenWallet).toHaveBeenCalledTimes(1);
});

test("my gifts lists real items and stats; reissue mints a fresh link after confirm", async () => {
  const item = {
    purchaseRef: "gcp_1", offerRef: "offer_30_100", title: "100GB 月度礼品卡",
    priceCoins: 30, themeId: "tech-future", status: "pending",
    claimEndAt: "2027-03-14T00:00:00.000Z",
    createdAt: "2026-12-14T00:00:00.000Z", claimedAt: null,
  };
  const myGifts = vi.fn(async () => ({
    items: [item], stats: { sent: 3, pending: 1, claimed: 2 },
  }));
  const reissue = vi.fn(async () => ({
    purchaseRef: "gcp_1", code: "B".repeat(32),
    claimEndAt: "2027-03-14T00:00:00.000Z", status: "pending",
  }));
  render(
    <PortalGiftcardMall locale="zh"
      giftcardClient={{ redeem: vi.fn(), myGifts, reissue }}
      commerceClient={{ listOffers: vi.fn(async () => []) }}
      sessionRef="cognito_read_only" />,
  );
  fireEvent.click(screen.getByRole("tab", { name: "我的赠礼" }));
  expect(await screen.findByText("100GB 月度礼品卡")).toBeInTheDocument();
  expect(screen.getByText("3")).toBeInTheDocument();
  expect(screen.getByText("2")).toBeInTheDocument();
  expect(screen.getByText("待领取", { selector: ".portal-giftmall__mine-status" }))
    .toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /重新生成领取链接/ }));
  expect(screen.getByText(/旧领取链接将立即失效/)).toBeInTheDocument();
  expect(reissue).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认重新生成" }));
  expect(await screen.findByText(/新领取链接已生成，旧链接已失效/)).toBeInTheDocument();
  const link = screen.getByLabelText("领取链接") as HTMLInputElement;
  expect(link.value).toContain(`/#portal=redeem&code=${"B".repeat(32)}`);
  expect(reissue).toHaveBeenCalledWith(expect.objectContaining({
    sessionRef: "cognito_read_only", purchaseRef: "gcp_1",
    idempotencyKey: expect.stringMatching(/^giftcard-reissue-/),
  }));
});

test("mall: email delivery sends claim mail after purchase, failure keeps success", async () => {
  const listOffers = vi.fn(async () => [planOffer(30, 100, 30)]);
  const purchase = vi.fn(async () => ({
    purchaseRef: "gcp_e", offerRef: "offer_30_100", priceCoins: 30,
    code: "B".repeat(32), claimEndAt: "2027-03-14T00:00:00.000Z",
    themeId: "tech-future", status: "pending", replayed: false,
  }));
  const giftEmail = vi.fn(async () => ({ sent: true as const }));
  render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem: vi.fn(), purchase, giftEmail }}
      commerceClient={{ listOffers }} sessionRef="cognito_read_only" />,
  );
  await screen.findAllByRole("button", { name: /赠送礼品卡/ });
  fireEvent.click(screen.getAllByRole("button", { name: /赠送礼品卡/ })[0]);
  const drawer = screen.getByRole("dialog", { name: "赠送礼品卡" });
  fireEvent.click(within(drawer).getByRole("button", { name: /发送至邮箱/ }));
  expect(within(drawer).getByRole("button", { name: "确认支付" })).toBeDisabled();
  fireEvent.change(within(drawer).getByLabelText(/收件人邮箱/), { target: { value: "friend@example.com" } });
  fireEvent.change(within(drawer).getByPlaceholderText(/写下你的祝福/), { target: { value: "生日快乐" } });
  expect(within(drawer).getByText("4/180")).toBeInTheDocument();
  fireEvent.click(within(drawer).getByRole("button", { name: "确认支付" }));
  await waitFor(() => expect(giftEmail).toHaveBeenCalledWith(expect.objectContaining({
    email: "friend@example.com", code: "B".repeat(32), message: "生日快乐",
  })));
  expect(await within(drawer).findByText(/领取邮件已发送/)).toBeInTheDocument();
});
