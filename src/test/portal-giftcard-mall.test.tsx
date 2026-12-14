import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { PortalGiftcardMall } from "../features/user-portal/giftcard/portal-giftcard-mall";
import {
  GIFTCARD_MALL_APPEARANCES,
  giftcardMallCategoryOf,
  giftcardMallDisplayName,
  giftcardMallFriendBenefit,
  giftcardMallProductOf,
} from "../features/user-portal/giftcard/giftcard-mall-model";
import type { PortalCoinOffer } from "../features/user-portal/commerce/api-contract";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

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
  // Only the three backend-registered appearances carry a snapshot id.
  expect(GIFTCARD_MALL_APPEARANCES.filter((item) => item.snapshotThemeId)
    .map((item) => item.snapshotThemeId))
    .toEqual(["tech-future", "cute-flink", "black-gold"]);
  expect(GIFTCARD_MALL_APPEARANCES.map((item) => item.nameZh)).toEqual([
    "科技未来", "场景氛围", "萌系动物", "黑金商务", "全息科技", "节日限定",
  ]);
  for (const item of GIFTCARD_MALL_APPEARANCES) {
    expect(item.art).toMatch(/^\/assets\/giftcard-themes\/.+\.webp$/);
  }
});

test("mall: catalog products, no invented reward ratios, drawer three steps, no fake order", async () => {
  const listOffers = vi.fn(async () => [planOffer(30, 100, 30), planOffer(365, 200, 200)]);
  render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem: vi.fn() }}
      commerceClient={{ listOffers }} sessionRef="cognito_read_only" />,
  );
  expect(screen.getByRole("heading", { name: "礼品卡商城" })).toBeInTheDocument();
  expect(screen.getByText("购买优惠礼品卡赠送他人")).toBeInTheDocument();
  // R2 banner zones + flow strip, ratios 待接入 without server config.
  expect(screen.getByText("购买礼品卡 · 赠好友 · 赢奖励")).toBeInTheDocument();
  expect(screen.getByText("赠礼折扣")).toBeInTheDocument();
  expect(screen.getByText("购买者奖励")).toBeInTheDocument();
  expect(screen.getAllByText("待接入").length).toBeGreaterThanOrEqual(2);
  for (const step of ["选择套餐", "选择包装", "购买并赠送"]) {
    expect(screen.getByText(step)).toBeInTheDocument();
  }
  expect(await screen.findByRole("heading", { name: "100GB 月度礼品卡" })).toBeInTheDocument();
  expect(screen.getByText("30", { selector: ".portal-giftmall__price strong" })).toBeInTheDocument();
  // Dual benefit lines; reward estimate is 待接入, never a number.
  expect(screen.getAllByText("好友获得")).toHaveLength(2);
  expect(screen.getAllByText("你的预计奖励")).toHaveLength(2);
  expect(screen.getAllByText(/待接入（奖励规则未配置）/)).toHaveLength(2);
  // No server reward config -> no 8折/100%/50% claims anywhere.
  expect(screen.queryByText(/100%/)).not.toBeInTheDocument();
  expect(screen.queryByText(/8折/)).not.toBeInTheDocument();
  expect(screen.getByText(/服务端配置接入后在此展示/)).toBeInTheDocument();
  expect(screen.getByText(/仅限赠送其他账户，本人不可兑换/)).toBeInTheDocument();

  // Six-appearance theme section with honest availability status.
  for (const name of ["科技未来", "场景氛围", "萌系动物", "黑金商务", "全息科技", "节日限定"]) {
    expect(screen.getByRole("button", { name: new RegExp(`${name}外观预览`) })).toBeInTheDocument();
  }
  expect(screen.getAllByText("已接入")).toHaveLength(3);
  expect(screen.getAllByText("待接入").length).toBeGreaterThanOrEqual(5);
  // Pending appearance: full face preview, dynamic preview disabled.
  fireEvent.click(screen.getByRole("button", { name: /节日限定外观预览/ }));
  const themeDialog = screen.getByRole("dialog", { name: "节日限定完整卡面预览" });
  expect(within(themeDialog).getByText(/后端快照尚未注册/)).toBeInTheDocument();
  expect(within(themeDialog).getByRole("button", { name: /动态开箱预览（待接入）/ })).toBeDisabled();
  fireEvent.click(within(themeDialog).getByRole("button", { name: "使用此外观" }));
  expect(screen.queryByRole("dialog", { name: "节日限定完整卡面预览" })).not.toBeInTheDocument();

  fireEvent.click(screen.getAllByRole("button", { name: /选择包装并购买/ })[0]);
  const drawer = screen.getByRole("dialog", { name: "购买礼品卡" });
  expect(drawer).toBeInTheDocument();
  // Drawer top product info + fixed summary bar.
  expect(within(drawer).getByText("预计支付")).toBeInTheDocument();
  expect(within(drawer).getByText("30 Coins")).toBeInTheDocument();
  expect(within(drawer).getByText("预计奖励")).toBeInTheDocument();
  for (const name of ["科技未来", "场景氛围", "萌系动物", "黑金商务", "全息科技", "节日限定"]) {
    expect(within(drawer).getByRole("button", { name: new RegExp(`^${name}（`) })).toBeInTheDocument();
  }
  // Festival was chosen in the theme section: its dynamic preview is
  // pending, so the drawer preview button is disabled, not faked.
  expect(within(drawer).getByRole("button", { name: /动态开箱预览（此外观待接入）/ })).toBeDisabled();
  fireEvent.click(within(drawer).getByRole("button", { name: /^黑金商务（已接入）$/ }));
  expect(within(drawer).getByRole("button", { name: "预览动态开箱效果" })).toBeEnabled();
  fireEvent.click(within(drawer).getByRole("button", { name: "下一步" }));
  fireEvent.click(within(drawer).getByRole("button", { name: /二维码赠送/ }));
  fireEvent.click(within(drawer).getByRole("button", { name: "下一步" }));
  expect(within(drawer).getByText(/赠礼购买尚未接入支付与发卡/)).toBeInTheDocument();
  expect(within(drawer).getByRole("button", { name: /确认订单（未接入）/ })).toBeDisabled();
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
    expect(screen.getAllByRole("heading", { name: "50GB 月度礼品卡" })).toHaveLength(2);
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
  expect(screen.queryByRole("button", { name: /选择包装并购买/ })).not.toBeInTheDocument();
});

test("redeem tab keeps the existing redemption panel; captured code lands there", async () => {
  const redeem = vi.fn();
  render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem }}
      commerceClient={{ listOffers: vi.fn(async () => []) }}
      sessionRef="cognito_read_only" initialCode={"A".repeat(32)} />,
  );
  // Unboxing first, exactly like the pre-mall panel; nothing redeemed.
  expect(screen.getByRole("button", { name: "开启礼盒" })).toBeInTheDocument();
  expect(redeem).not.toHaveBeenCalled();
});

test("my gifts: frame with explicit not-connected note, no numbers", () => {
  render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem: vi.fn() }}
      commerceClient={{ listOffers: vi.fn(async () => []) }}
      sessionRef="cognito_read_only" />,
  );
  fireEvent.click(screen.getByRole("tab", { name: "我的赠礼" }));
  expect(screen.getByText(/我的赠礼记录接口尚未接入/)).toBeInTheDocument();
  expect(screen.getAllByText("—")).toHaveLength(4);
});
