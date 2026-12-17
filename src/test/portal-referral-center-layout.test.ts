import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const stylesheet = readFileSync(resolve("src/styles/portal-static-preserve/user-portal-commerce.css"), "utf8");
const panel = readFileSync(resolve("src/features/user-portal/referrals/portal-referral-panel.tsx"), "utf8");
const referralCss = stylesheet.slice(
  stylesheet.indexOf("/* Referral invitations"),
  stylesheet.indexOf("/* Gift card redemption split layout"),
);

describe("Referral invitations two-column layout contract", () => {
  test("drops the marketing banner, gift art and four stat cards", () => {
    expect(panel).not.toContain("portal-referral-hero");
    expect(panel).not.toContain("ReferralHeroArt");
    expect(panel).not.toContain("邀请好友，共享奖励");
    expect(referralCss).not.toContain("portal-referral-hero");
    expect(referralCss).not.toContain("portal-referral-stat {");
    expect(referralCss).not.toContain("#7c3aed");
    expect(referralCss).not.toContain("linear-gradient");
  });

  test("white SaaS page, left 65 / right 35 with one divider", () => {
    expect(referralCss).toContain("background: #ffffff;");
    expect(referralCss).toContain("grid-template-columns: minmax(0, 65fr) minmax(0, 35fr);");
    expect(referralCss).toContain("column-gap: 32px;");
    expect(referralCss).toContain("border-left: 1px solid #e8ecf2;");
    expect(referralCss).toContain("#155cff");
    expect(panel).toContain("portal-referral-main");
    expect(panel).toContain("portal-referral-aside");
  });

  test("overview is one integrated band with tabular figures", () => {
    expect(referralCss).toContain(".portal-v2-shell .portal-referral-overview {");
    expect(referralCss).toContain("grid-template-columns: repeat(4, minmax(0, 1fr));");
    expect(referralCss).toContain("font-variant-numeric: tabular-nums;");
    expect(referralCss).not.toContain("var(--portal-font-mono)");
  });

  test("records are tabs over real aggregates only, never fabricated rows", () => {
    expect(panel).toContain('role="tablist"');
    expect(panel).toContain("暂无逐条邀请明细");
    expect(panel).toContain("暂无逐条奖励明细");
    expect(panel).not.toContain("test***@gmail.com");
  });

  test("stacks on tablet/mobile, primary action is brand blue", () => {
    expect(referralCss).toContain("@media (max-width: 1024px)");
    expect(referralCss).toContain("@media (max-width: 640px)");
    expect(referralCss).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(referralCss).toContain("background: #155cff;");
  });

  test("only the shared modal backdrop blurs; motion stays light and finite", () => {
    expect(referralCss.match(/^\s*backdrop-filter: blur\(10px\);$/gm)).toHaveLength(1);
    expect(referralCss).toContain("200ms ease");
    expect(referralCss).not.toContain("animation: infinite");
    expect(referralCss).toContain("@media (prefers-reduced-motion: reduce)");
  });

  test("reward figures bind to the live policy instead of hard-coded values", () => {
    expect(panel).toContain("policy.rateBps / 100");
    expect(panel).toContain("policy.attributionDays");
    expect(panel).toContain("policy.confirmationDays");
    expect(panel).not.toContain("20%");
    expect(panel).not.toContain("60 天");
  });
});
