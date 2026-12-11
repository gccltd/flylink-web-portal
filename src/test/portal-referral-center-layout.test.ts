import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const stylesheet = readFileSync(resolve("src/styles/portal-static-preserve/user-portal-commerce.css"), "utf8");
const panel = readFileSync(resolve("src/features/user-portal/referrals/portal-referral-panel.tsx"), "utf8");
const referralCss = stylesheet.slice(
  stylesheet.indexOf("/* Referral rewards center"),
  stylesheet.indexOf(".portal-v2-shell .portal-commerce-layout--wallet {"),
);

describe("Referral rewards center layout contract", () => {
  test("drops the outer commerce box and renders as a flat grid", () => {
    expect(panel).not.toContain("portal-commerce-layout");
    expect(referralCss).toContain(".portal-v2-shell .portal-referral-center {");
    expect(referralCss).toContain("display: grid;");
  });

  test("hero is 180-220px with a 65/35 split and no clipped art", () => {
    expect(referralCss).toContain("min-height: 200px;");
    expect(referralCss).toContain("grid-template-columns: minmax(0, 65%) minmax(0, 35%);");
    expect(referralCss).toContain("overflow: hidden;");
  });

  test("four stat cards use tabular figures at 28-32px, never a code font", () => {
    expect(referralCss).toContain("grid-template-columns: repeat(4, minmax(0, 1fr));");
    expect(referralCss).toContain("min-height: 108px;");
    expect(referralCss).toContain("font-size: 30px;");
    expect(referralCss).toContain("font-variant-numeric: tabular-nums;");
    expect(referralCss).not.toContain("var(--portal-font-mono)");
  });

  test("flow is 70:30 on wide screens, two columns mid, stacked narrow", () => {
    expect(referralCss).toContain("grid-template-columns: minmax(0, 7fr) minmax(0, 3fr);");
    expect(referralCss).toContain("@media (max-width: 1100px)");
    expect(referralCss).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(referralCss).toContain("@media (max-width: 640px)");
    expect(referralCss).toContain("grid-template-columns: minmax(0, 1fr);");
  });

  test("primary action is a blue-purple gradient at 44-48px", () => {
    expect(referralCss).toContain("background: linear-gradient(135deg, #4f46e5, #7c3aed);");
    expect(referralCss).toContain("min-height: 46px;");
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
