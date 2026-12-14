import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { PortalGiftcardMall } from "../features/user-portal/giftcard/portal-giftcard-mall";
import {
  GIFTCARD_MALL_APPEARANCES,
  giftcardMallCategoryOf,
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
});

test("mall: catalog products, no invented reward ratios, drawer three steps, no fake order", async () => {
  const listOffers = vi.fn(async () => [planOffer(30, 100, 30), planOffer(365, 200, 200)]);
  render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem: vi.fn() }}
      commerceClient={{ listOffers }} sessionRef="cognito_read_only" />,
  );
  expect(screen.getByRole("heading", { name: "礼品卡商城" })).toBeInTheDocument();
  expect(screen.getByText("购买优惠礼品卡赠送他人")).toBeInTheDocument();
  expect(await screen.findByText("100GB 30天套餐")).toBeInTheDocument();
  expect(screen.getByText("30 Coins")).toBeInTheDocument();
  // No server reward config -> no 8折/100%/50% claims anywhere.
  expect(screen.queryByText(/100%/)).not.toBeInTheDocument();
  expect(screen.getByText(/服务端配置接入后在此展示/)).toBeInTheDocument();
  expect(screen.getByText(/仅限赠送其他账户/)).toBeInTheDocument();

  fireEvent.click(screen.getAllByRole("button", { name: "赠送" })[0]);
  expect(screen.getByRole("dialog", { name: "购买礼品卡" })).toBeInTheDocument();
  for (const name of ["科技未来", "场景氛围", "萌系动物", "黑色经典商务", "全息科技", "节日限定"]) {
    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole("button", { name: "节日限定" }));
  fireEvent.click(screen.getByRole("button", { name: "下一步" }));
  fireEvent.click(screen.getByRole("button", { name: /二维码赠送/ }));
  fireEvent.click(screen.getByRole("button", { name: "下一步" }));
  expect(screen.getByText(/赠礼购买尚未接入支付与发卡/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /确认订单（未接入）/ })).toBeDisabled();
});

test("mall: no catalog -> honest empty state, no sample products", async () => {
  render(
    <PortalGiftcardMall locale="zh" giftcardClient={{ redeem: vi.fn() }}
      commerceClient={null} sessionRef="cognito_read_only" />,
  );
  expect(await screen.findByText(/暂无可赠送的商品/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "赠送" })).not.toBeInTheDocument();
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
