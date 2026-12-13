// Marketplace blue-white upgrade (Yi, 2026-12-12): advantage strip
// copy stays within verified product rules (no auto-renewal promise),
// region flags are real local 3:2 SVG artwork (never emoji), unknown
// regions render the verified real list, and overflow collapses to
// "+N" with the full names on hover.
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, test } from "vitest";
import {
  MarketplaceBlueWhiteHeader,
  MarketplaceCardFeatures,
  MarketplaceSkeleton,
  MarketplaceSubscriptionNotice
} from "../features/user-portal/marketplace-bluewhite";
import { MarketplaceRegionFlags } from "../features/user-portal/marketplace-regions";
import {
  PORTAL_PLAN_REGION_CODES,
  PORTAL_REGION_FLAGS
} from "../features/user-portal/marketplace-regions-data";

afterEach(() => cleanup());

const EMOJI_FLAG = /[\u{1F1E6}-\u{1F1FF}]{2}/u;

describe("Marketplace blue-white header and advantages", () => {
  test("header names the current plan once with its expiry", () => {
    render(
      <MarketplaceBlueWhiteHeader
        currentPlanTitle="200 GB 年度套餐"
        currentPlanValidUntil="2027-09-05T00:04:00.000Z"
        locale="zh"
      />
    );
    expect(screen.getByRole("heading", { name: "套餐商城", level: 2 })).toBeInTheDocument();
    expect(screen.getByText(/当前套餐：200 GB 年度套餐，有效期至/)).toBeInTheDocument();
  });

  test("card features use only verified claims, never auto-renewal", () => {
    const monthly = render(<MarketplaceCardFeatures annual={false} locale="zh" />);
    for (const title of ["高速稳定", "安全隐私", "多端支持"]) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(monthly.container.textContent).not.toMatch(/自动续|不限速|无限设备|优先线路|路由器/);
    expect(monthly.container.textContent).not.toMatch(EMOJI_FLAG);
    cleanup();
    render(<MarketplaceCardFeatures annual locale="zh" />);
    expect(screen.getByText("随时续费")).toBeInTheDocument();
    expect(screen.getByText("续费立即生效，可叠加购买")).toBeInTheDocument();
    expect(screen.queryByText("多端支持")).not.toBeInTheDocument();
  });

  test("notice bar defaults to stacking rule and folds in pending switch", () => {
    const { rerender } = render(<MarketplaceSubscriptionNotice locale="zh" />);
    expect(screen.getByText(/新购套餐将在当前套餐到期后生效，支持叠加购买/)).toBeInTheDocument();
    rerender(
      <MarketplaceSubscriptionNotice
        locale="zh"
        pendingText="待生效降级：50 GB 月度套餐，2027年9月5日 00:04 生效。续费或升级会取消该降级。"
      />
    );
    expect(screen.getByText(/待生效降级：50 GB 月度套餐/)).toBeInTheDocument();
  });

  test("skeleton renders three card placeholders", () => {
    const { container } = render(<MarketplaceSkeleton locale="zh" />);
    expect(container.querySelectorAll(".portal-marketplace-skeleton__card")).toHaveLength(3);
  });
});

describe("Marketplace region flags", () => {
  test("default codes are the verified real regions, nothing invented", () => {
    // Verified 2026-12-12 from production D1 node tables (see
    // marketplace-regions-data.ts): HK/TW/SG/KR/US only — inactive
    // JP/DE/GB nodes and OTHER-coded nodes are never shown.
    expect(PORTAL_PLAN_REGION_CODES).toEqual(["HK", "TW", "SG", "KR", "US"]);
    render(<MarketplaceRegionFlags locale="zh" />);
    const flags = screen.getAllByRole("img");
    expect(flags.map((flag) => flag.getAttribute("alt"))).toEqual([
      "中国香港", "中国台湾", "新加坡", "韩国", "美国"
    ]);
    for (const flag of flags) {
      expect(flag.getAttribute("title")).toBe(flag.getAttribute("alt"));
      expect(flag.getAttribute("width")).toBe("24");
      expect(flag.getAttribute("height")).toBe("16");
    }
  });

  test("configured regions render local SVG flags at 24x16 with names", () => {
    render(<MarketplaceRegionFlags codes={["HK", "JP", "SG"]} locale="zh" />);
    const flags = screen.getAllByRole("img");
    expect(flags).toHaveLength(3);
    expect(flags.map((flag) => flag.getAttribute("alt"))).toEqual(["中国香港", "日本", "新加坡"]);
    for (const flag of flags) {
      expect(flag.getAttribute("width")).toBe("24");
      expect(flag.getAttribute("height")).toBe("16");
      expect(flag.getAttribute("title")).toBe(flag.getAttribute("alt"));
      // Local artwork only: a hashed asset file or Vite's inlined
      // data URI for these sub-4KB SVGs — never a remote URL.
      expect(flag.getAttribute("src")).toMatch(/(\.svg|data:image\/svg)/);
      expect(flag.getAttribute("src")).not.toMatch(/^https?:/);
    }
  });

  test("overflow collapses to +N with the remaining names on hover", () => {
    const codes = Object.keys(PORTAL_REGION_FLAGS) as Array<keyof typeof PORTAL_REGION_FLAGS>;
    render(<MarketplaceRegionFlags codes={codes} locale="zh" />);
    expect(screen.getAllByRole("img")).toHaveLength(6);
    const more = screen.getByText(`+${codes.length - 6}`);
    expect(more.getAttribute("title")).toContain("英国");
  });
});
