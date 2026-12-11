import { createElement } from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  PortalCoinCommerceClient,
  PortalCoinOffer
} from "../features/user-portal/commerce";
import type { PortalPlanSwitchState } from "../features/user-portal/commerce/api-contract";
import { MarketplacePanel } from "../features/user-portal/portal-marketplace-panel";

const sessionRef = "portal_session_marketplace_responsive";

function planOffer(
  offerRef: string,
  titleZh: string,
  amount: number,
  durationDays: number,
  monthlyTrafficGb: number
): PortalCoinOffer {
  return {
    offerRef,
    offerVersionRef: `${offerRef}_v1`,
    category: "plan",
    title: { zh: titleZh, en: titleZh },
    summary: { zh: "服务端套餐说明", en: "Server plan summary" },
    importantNotices: { zh: [], en: [] },
    baseCoinUnits: amount,
    referencePrice: { currency: "CNY", amountMinor: amount * 100 },
    acceptedCoinTypes: ["paid_coins"],
    delivery: {
      kind: "subscription_plan",
      durationDays,
      monthlyTrafficGb,
      trafficGb: null,
      neverExpires: false,
      discountBasisPoints: 0
    }
  };
}

const offers = [
  planOffer("offer_plan_100gb", "100 GB 月度套餐", 30, 30, 100),
  planOffer("offer_plan_50gb", "50 GB 月度套餐", 20, 30, 50),
  planOffer("offer_plan_200gb", "200 GB 年度套餐", 200, 365, 200)
];

const switchState: PortalPlanSwitchState = {
  current: { offerRef: "offer_plan_200gb", validUntil: "2027-09-05T00:04:00.000Z" },
  pendingSwitch: { toOfferRef: "offer_plan_50gb", effectiveAt: "2027-09-05T00:04:00.000Z" },
  offers: [
    {
      offerRef: "offer_plan_100gb",
      action: "unavailable",
      chargeUnits: null,
      creditUnits: null,
      effectiveAt: null,
      reasonCode: null
    },
    {
      offerRef: "offer_plan_50gb",
      action: "downgrade",
      chargeUnits: 20,
      creditUnits: 0,
      effectiveAt: "2027-09-05T00:04:00.000Z",
      reasonCode: null
    },
    {
      offerRef: "offer_plan_200gb",
      action: "current_renew",
      chargeUnits: 200,
      creditUnits: 0,
      effectiveAt: null,
      reasonCode: null
    }
  ]
};

function commerceClient(): PortalCoinCommerceClient {
  return {
    listOffers: vi.fn(async () => offers),
    listOrders: vi.fn(async () => ({ orders: [], nextCursor: null })),
    getOffer: vi.fn(async ({ offerRef }: { offerRef: string }) =>
      offers.find((offer) => offer.offerRef === offerRef) ?? offers[0]),
    readPlanSwitchState: vi.fn(async () => switchState),
    previewCheckout: vi.fn(),
    createOrder: vi.fn(),
    getOrder: vi.fn(),
    getDataPackDelivery: vi.fn(),
    rotateDataPackDelivery: vi.fn(),
    cancelOrder: vi.fn()
  };
}

async function openMarketplace() {
  render(createElement(MarketplacePanel, {
    commerceClient: commerceClient(),
    locale: "zh",
    sessionRef,
    theme: "light"
  }));
  await screen.findByRole("heading", { name: "套餐商城", level: 2 });
  await screen.findByText("暂无已拥有的流量包。");
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Marketplace responsive header and dedup", () => {
  test("shows the page header once with the current plan named a single time", async () => {
    await openMarketplace();
    expect(screen.getByText("管理当前套餐，选购适合你的流量方案。")).toBeInTheDocument();
    // The current plan + expiry appears exactly once (the header line);
    // the three cards no longer repeat it.
    expect(screen.getAllByText(/当前套餐：200 GB 年度套餐/).length).toBe(1);
    expect(screen.getByText(/当前套餐：200 GB 年度套餐，有效期至/)).toBeInTheDocument();
    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(within(card).queryByText(/当前套餐：200 GB 年度套餐/)).toBeNull();
    }
  });

  test("keeps the pending downgrade banner with the server date and time", async () => {
    await openMarketplace();
    const banner = screen.getByRole("status");
    expect(banner).toHaveTextContent("待生效降级：50 GB 月度套餐");
    expect(banner).toHaveTextContent("2027年9月5日");
    expect(banner).toHaveTextContent("续费或升级会取消该降级。");
  });

  test("shows the three server prices with the downgrade button on one line", async () => {
    await openMarketplace();
    expect(screen.getByText("30")).toBeInTheDocument();
    expect(screen.getByText("20")).toBeInTheDocument();
    expect(screen.getByText("200")).toBeInTheDocument();
    const downgrade = screen.getByRole("button", { name: /期末降级（2027年9月5日）/ });
    expect(downgrade).toBeEnabled();
    expect(downgrade.textContent).not.toContain("00:04");
    expect(screen.getByRole("button", { name: /续费/ })).toBeEnabled();
    expect(screen.getAllByRole("button", { name: /继续购买/ })).toHaveLength(1);
    expect(screen.getByText("当前套餐")).toBeInTheDocument();
    expect(screen.getByText("可叠加购买")).toBeInTheDocument();
  });

  test("keeps the owned-packs empty state and the stackable rules on the cards", async () => {
    await openMarketplace();
    expect(screen.getByText("暂无已拥有的流量包。")).toBeInTheDocument();
    expect(screen.getByText("已拥有的流量包")).toBeInTheDocument();
    expect(screen.getAllByText(/排队生效，可叠加购买/).length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(screen.queryByText(/正在读取已拥有的流量包/)).toBeNull();
    });
  });
});
