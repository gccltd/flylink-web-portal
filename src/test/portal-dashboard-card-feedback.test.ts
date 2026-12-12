import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

// Card touch feedback (Yi 2026-12-11): hover/press feedback is strictly
// split by clickability, and it intentionally reverses the unmerged
// 2026-11-20 removal (commit 084c25b, never landed on main, so there is no
// "no :hover / :active anywhere" assertion at HEAD to update — this test is
// the new guard instead).
//
// Allowlist:
//   1. Display-only container cards stay static — no hover lift, border or
//      shadow change. That covers the hero card (current plan / remaining
//      traffic / wallet balance cells), the wallet card, the start card,
//      the marketplace panel and the subscription/connection-management
//      panel (which shares the marketplace panel class).
//   2. Clickable order rows get light hover only: brighter background +
//      slightly deeper border, pointer cursor, visible focus ring, press
//      scale — never a sideways/vertical shift.
//   3. Buttons and icons inside the cards keep light hover + press
//      (scale ~0.985) + visible focus; their business logic, copy, layout
//      and colours are untouched.
//
// The reduced-motion blocks still list the panel :hover selectors as a
// neutralising guard (transition/transform none); those occurrences are
// not live feedback and are pinned separately below.

const V3 = "src/styles/portal-static-preserve/user-portal-web-dashboard-v3.css";
const V44 = "src/styles/portal-static-preserve/user-portal-concept-v4.css";
const SHELL = "src/styles/portal-static-preserve/user-portal-desktop-shell.css";
const SUBSCRIPTION = "src/styles/portal-static-preserve/user-portal-subscription-dashboard.css";

function read(rel: string) {
  return readFileSync(resolve(rel), "utf8");
}

function sliceBetween(text: string, startMarker: string, endMarker: string) {
  const start = text.indexOf(startMarker);
  expect(start).toBeGreaterThan(-1);
  const end = text.indexOf(endMarker, start);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end);
}

describe("Dashboard card touch feedback (Yi 2026-12-11)", () => {
  test("keeps the four dashboard panels and the plan article static on hover", () => {
    const v3 = read(V3);
    const hoverBlock = sliceBetween(
      v3,
      "@media (hover: hover) and (pointer: fine) and (min-width: 1024px)",
      ".portal-v2-hero-action:focus-visible"
    );
    for (const selector of [
      ".portal-v2-dashboard-marketplace:hover",
      ".portal-v2-dashboard-orders:hover",
      ".portal-v2-dashboard-wallet:hover",
      ".portal-v2-dashboard-start:hover"
    ]) {
      expect(hoverBlock).not.toContain(selector);
    }
    expect(hoverBlock).not.toContain("translateY(-1px)");
    expect(hoverBlock).not.toContain("translateX(2px)");
    expect(v3).not.toContain(".portal-marketplace-card article:hover");

    const concept = read(V44);
    expect(concept).not.toContain("article.portal-marketplace-card__dashboard-layout:hover");
    const finePointerBlock = sliceBetween(
      concept,
      "@media (hover: hover) and (pointer: fine) {",
      "@supports (backdrop-filter: blur(1px))"
    );
    expect(finePointerBlock).not.toContain("article:hover");
    expect(finePointerBlock).not.toContain("translateX(1px)");
    // The reduced-motion guard still neutralises the panel hover states.
    expect(concept).toContain(".portal-v2-dashboard-marketplace:hover");
    expect(concept).toContain(".portal-v2-dashboard-orders:hover");
  });

  test("gives clickable order rows light hover, pointer cursor and a focus ring, with no shift", () => {
    const v3 = read(V3);
    const hoverBlock = sliceBetween(
      v3,
      "@media (hover: hover) and (pointer: fine) and (min-width: 1024px)",
      ".portal-v2-hero-action:focus-visible"
    );
    expect(hoverBlock).toContain(".portal-v2-dashboard-orders .portal-v2-list button:hover");
    expect(hoverBlock).toContain("background: rgba(165, 192, 255, 0.13)");
    expect(hoverBlock).toContain("box-shadow: inset 2px 0 0 rgba(66, 218, 247, 0.70)");
    expect(hoverBlock).toContain("scale(0.985)");
    expect(v3).toContain(".portal-v2-dashboard-orders .portal-v2-list button:focus-visible");
    expect(v3).toContain("outline: 3px solid #48baf0;");

    const shell = read(SHELL);
    const rowBase = sliceBetween(
      shell,
      ".portal-v2-shell.portal-v2-shell--web .portal-v2-dashboard-orders .portal-v2-list button {",
      ".portal-v2-shell.portal-v2-shell--web .portal-v2-dashboard-orders .portal-v2-list button:last-child"
    );
    expect(rowBase).toContain("cursor: pointer");
    const rowHover = sliceBetween(
      shell,
      ".portal-v2-shell.portal-v2-shell--web .portal-v2-dashboard-orders .portal-v2-list button:hover {",
      ".portal-v2-shell.portal-v2-shell--web .portal-v2-dashboard-orders .portal-v2-dashboard-order-main strong"
    );
    expect(rowHover).toContain("border-color: var(--portal-divider-strong)");
    expect(rowHover).toContain("background: var(--portal-bg-secondary)");
    expect(rowHover).not.toContain("transform");
    const darkRowHover = sliceBetween(
      shell,
      ".portal-v2-shell.portal-v2-shell--web[data-portal-theme=\"dark\"] .portal-v2-dashboard-orders .portal-v2-list button:hover {",
      ".portal-v2-shell.portal-v2-shell--web[data-portal-theme=\"dark\"] .portal-v2-dashboard-orders .portal-v2-dashboard-order-main strong"
    );
    expect(darkRowHover).toContain("border-color: var(--portal-divider-strong)");
    expect(darkRowHover).not.toContain("transform");
  });

  test("keeps light hover, press scale and focus on the buttons inside the cards", () => {
    const v3 = read(V3);
    expect(v3).toContain(".portal-v2-hero-action:hover");
    expect(v3).toContain(".portal-v2-dashboard-wallet > .portal-primary-button:hover:not(:disabled)");
    expect(v3).toContain(".portal-v2-dashboard-start > .portal-primary-button:hover:not(:disabled)");
    expect(v3).toContain(".portal-v2-dashboard-wallet > .portal-primary-button:focus-visible");

    const concept = read(V44);
    // The marketplace purchase button keeps its hover; only the plan
    // article around it went static.
    expect(concept).toContain(".portal-marketplace-card__dashboard-layout .portal-marketplace-card__purchase:hover:not(:disabled)");

    const shell = read(SHELL);
    expect(shell).toContain(".portal-v2-shell.portal-v2-shell--web .portal-subscription-action:hover:not(:disabled)");
    expect(shell).toContain(".portal-v2-shell.portal-v2-shell--web .portal-subscription-client:hover:not(:disabled)");
    expect(shell).toContain(".portal-v2-shell.portal-v2-shell--web .portal-link-button:hover");
    expect(shell).toContain(".portal-v2-shell.portal-v2-shell--web .portal-link-button:focus-visible");

    const subscription = read(SUBSCRIPTION);
    expect(subscription).toContain(".portal-subscription-action:active:not(:disabled)");
    expect(subscription).toContain("transform:translateY(1px) scale(.985)");
    expect(subscription).toContain(".portal-subscription-action:focus-visible");
  });
});
