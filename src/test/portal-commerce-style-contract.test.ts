import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const DESKTOP_MEDIA = "(min-width: 721px)";
const COMPACT_MARKETPLACE_MEDIA = "(max-width: 720px)";
const WIDE_MARKETPLACE_MEDIA = "(min-width: 1101px)";
const REDUCED_MOTION_MEDIA = "(prefers-reduced-motion: reduce)";
const desktopStyles = readFileSync(
  resolve("src/styles/portal-static-preserve/user-portal-desktop.css"),
  "utf8"
);
const commerceStyles = readFileSync(
  resolve("src/styles/portal-static-preserve/user-portal-commerce.css"),
  "utf8"
);
const glassStyles = readFileSync(
  resolve("src/styles/portal-static-preserve/user-portal-glass-3pages.css"),
  "utf8"
);

function normalizedSelectors(rule: CSSStyleRule) {
  return rule.selectorText
    .split(",")
    .map((selector) => selector.replace(/\s+/g, " ").trim());
}

function mediaDeclaration(
  css: string,
  condition: string,
  selector: string,
  property: string
) {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);

  const sheet = style.sheet;
  let value = "";

  if (sheet) {
    for (const rule of Array.from(sheet.cssRules)) {
      if (
        rule instanceof CSSMediaRule
        && rule.conditionText === condition
      ) {
        for (const nestedRule of Array.from(rule.cssRules)) {
          if (
            nestedRule instanceof CSSStyleRule
            && normalizedSelectors(nestedRule).includes(selector)
          ) {
            value = nestedRule.style.getPropertyValue(property).trim() || value;
          }
        }
      }
    }
  }

  style.remove();
  return value;
}

function desktopDeclaration(
  css: string,
  selector: string,
  property: string
) {
  return mediaDeclaration(css, DESKTOP_MEDIA, selector, property);
}

function baseDeclaration(css: string, selector: string, property: string) {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  try {
    let value = "";
    for (const rule of Array.from(style.sheet?.cssRules ?? [])) {
      if (rule instanceof CSSStyleRule && normalizedSelectors(rule).includes(selector)) {
        value = rule.style.getPropertyValue(property).trim() || value;
      }
    }
    return value;
  } finally {
    style.remove();
  }
}

describe("Portal commerce desktop style contract", () => {
  test("gives every product the same price hierarchy and readable summary", () => {
    const card = ".portal-v2-shell .portal-marketplace-card";
    expect(baseDeclaration(commerceStyles, `${card} article`, "background")).toBe("var(--portal-commerce-surface-raised)");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-card__amount", "font-size")).toBe("48px");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-card__unit", "font-size")).toBe("15px");
    expect(baseDeclaration(commerceStyles, `${card} > article > p`, "font-weight")).toBe("400");
    expect(baseDeclaration(commerceStyles, `${card} > article > p`, "line-height")).toBe("1.7");
    expect(commerceStyles).not.toContain("portal-marketplace-card--subscription");
    expect(commerceStyles).not.toContain("portal-marketplace-card__facts");
    expect(commerceStyles).not.toContain("portal-marketplace-card__notices");
  });

  test("keeps the single purchase CTA full width and accessible for every product", () => {
    const actions = ".portal-v2-shell .portal-marketplace-card__actions";
    expect(baseDeclaration(commerceStyles, actions, "display")).toBe("grid");
    expect(baseDeclaration(commerceStyles, actions, "grid-template-columns")).toBe("minmax(0, 1fr)");
    expect(baseDeclaration(commerceStyles, actions, "margin-top")).toBe("auto");
    expect(baseDeclaration(commerceStyles, `${actions} button`, "width")).toBe("100%");
    expect(baseDeclaration(commerceStyles, `${actions} button`, "min-height")).toBe("48px");
    expect(baseDeclaration(commerceStyles, `${actions} button`, "white-space")).toBe("normal");
    expect(baseDeclaration(commerceStyles, `${actions} button.portal-marketplace-card__purchase`, "background")).toBe("var(--portal-commerce-primary)");
    expect(baseDeclaration(commerceStyles, `${actions} button:disabled`, "background")).toBe("var(--portal-commerce-disabled-surface)");
    expect(baseDeclaration(commerceStyles, `${actions} button:focus-visible`, "outline")).toBe("3px solid var(--portal-commerce-accent)");
  });

  test("keeps recharge amounts above full-width actions even on narrow screens", () => {
    const card = ".portal-v2-shell .portal-recharge-offers li";
    expect(baseDeclaration(commerceStyles, card, "display")).toBe("grid");
    expect(baseDeclaration(commerceStyles, card, "grid-template-columns")).toBe("minmax(0, 1fr)");
    expect(baseDeclaration(commerceStyles, card, "justify-content")).toBe("stretch");
    const action = ".portal-v2-shell .portal-recharge-offers button";
    expect(baseDeclaration(commerceStyles, action, "width")).toBe("100%");
    expect(baseDeclaration(commerceStyles, action, "white-space")).toBe("normal");
  });

  test("makes recharge alerts and recovery text consume the readable day/night wallet token at every width", () => {
    expect(baseDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-recharge-dialog > .portal-recharge-state",
      "color"
    )).toBe("var(--portal-wallet-text)");
    for (const [theme, expected] of [["dark", "#f0f6fc"], ["light", "#1f2937"]] as const) {
      const shell = theme === "light" ? '.portal-v2-shell[data-portal-theme="light"]' : ".portal-v2-shell";
      expect(baseDeclaration(
        commerceStyles,
        `${shell} .portal-commerce-layout--wallet`,
        "--portal-wallet-text"
      )).toBe(expected);
      expect(desktopDeclaration(
        commerceStyles,
        `${shell} .modal-backdrop .portal-recharge-dialog`,
        "--portal-wallet-text"
      )).toBe(expected);
    }
  });

  // Frozen-value change (2026-11-17 concept topbar, Yi-approved round):
  // the desktop utility actions were `display: none` ("header focused on
  // title and global search"). The approved topbar puts bell / help /
  // user / theme-language controls there instead, so desktop now shows
  // them (`display: flex`, `width: auto`). The 44px global search and the
  // settings grid below are unchanged frozen values.
  test("keeps the signed-in desktop Header with title, global search, and topbar utility actions", () => {
    expect(desktopDeclaration(
      desktopStyles,
      ".portal-v2-shell .portal-v2-utility-actions",
      "display"
    )).toBe("flex");
    expect(desktopDeclaration(
      desktopStyles,
      ".portal-v2-shell .portal-v2-utility-actions",
      "width"
    )).toBe("auto");
    expect(desktopDeclaration(
      desktopStyles,
      ".portal-v2-shell .portal-v2-global-search input",
      "min-height"
    )).toBe("44px");
    expect(desktopDeclaration(
      desktopStyles,
      ".portal-v2-shell .portal-v2-settings-preference-grid",
      "display"
    )).toBe("grid");
  });

  test("keeps compact secondary controls on the frozen 40px control token", () => {
    expect(desktopDeclaration(
      desktopStyles,
      ".portal-v2-shell .portal-secondary-button.compact",
      "min-height"
    )).toBe("40px");
  });

  test("centers Marketplace, Wallet, and Orders in the same 1320px content frame", () => {
    [
      ".portal-v2-shell .portal-commerce-layout--marketplace",
      ".portal-v2-shell .portal-commerce-layout--wallet",
      ".portal-v2-shell .portal-orders-panel"
    ].forEach((selector) => {
      expect(desktopDeclaration(commerceStyles, selector, "max-width")).toBe("1320px");
      expect(desktopDeclaration(commerceStyles, selector, "margin-inline")).toBe("auto");
    });
  });

  test("gives each category a full row with two tablet and three desktop product columns", () => {
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-commerce-layout--marketplace", "grid-template-columns")).toBe("minmax(0, 1fr)");
    for (const state of ["portal-marketplace-state", "portal-marketplace-flow-state"]) {
      expect(desktopDeclaration(commerceStyles, `.portal-v2-shell .portal-commerce-layout--marketplace > .${state}`, "grid-column")).toBe("1 / -1");
    }
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-grid", "grid-template-columns")).toBe("repeat(2, minmax(0, 1fr))");
    expect(mediaDeclaration(commerceStyles, WIDE_MARKETPLACE_MEDIA, ".portal-v2-shell .portal-marketplace-grid", "grid-template-columns")).toBe("repeat(3, minmax(0, 1fr))");
    expect(commerceStyles).not.toContain(".portal-marketplace-group:only-of-type");
  });

  test("returns Marketplace groups and cards to one column on mobile", () => {
    expect(mediaDeclaration(commerceStyles, COMPACT_MARKETPLACE_MEDIA, ".portal-v2-shell .portal-marketplace-grid", "grid-template-columns")).toBe("minmax(0, 1fr)");
  });

  test("keeps cards equal-height with no fixed content height or clipped summary", () => {
    const card = ".portal-v2-shell .portal-marketplace-card";
    expect(baseDeclaration(commerceStyles, `${card} article`, "height")).toBe("100%");
    expect(baseDeclaration(commerceStyles, `${card} article`, "display")).toBe("flex");
    expect(baseDeclaration(commerceStyles, `${card} article`, "flex-direction")).toBe("column");
    expect(baseDeclaration(commerceStyles, `${card} article`, "padding")).toBe("20px");
    expect(baseDeclaration(commerceStyles, `${card} > article > p`, "overflow")).toBe("");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-card__price dd", "font-variant-numeric")).toBe("tabular-nums");
    expect(desktopDeclaration(commerceStyles, '.portal-v2-shell[data-portal-theme="light"] .portal-commerce-layout--marketplace', "--portal-commerce-muted")).toBe("#334155");
  });

  test("rebuilds the mall banner, info boxes and owned-packs empty state to the concept geometry", () => {
    // Pending-downgrade banner: compact at desktop widths (the 64px
    // min-height + 12px padding band), with a 40px icon tile.
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-plan-switch", "min-height")).toBe("64px");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-plan-switch__icon", "width")).toBe("40px");
    // Info box: two lines at 14px/1.65 plus 12px padding is 70px, so
    // every card's box is the same height.
    expect(baseDeclaration(
      commerceStyles,
      ".portal-v2-shell.portal-v2-shell--web .portal-commerce-layout--marketplace .portal-marketplace-card article > p.portal-marketplace-card__info",
      "min-height"
    )).toBe("70px");
    // Current plan: cyan highlight, not the old purple.
    expect(baseDeclaration(
      commerceStyles,
      ".portal-v2-shell.portal-v2-shell--web[data-portal-theme=\"light\"] .portal-commerce-layout--marketplace .portal-marketplace-card.portal-marketplace-card--current article",
      "border-color"
    )).toBe("#0ea5b7");
    // Owned packs empty state: stacked icon above the text with tight
    // spacing, ~120px tall in total (14 + 25 heading + 12 gap + 55
    // empty + 14), down from the 129px one-line row.
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-owned-data-packs__empty", "flex-direction")).toBe("column");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-owned-data-packs__empty", "min-height")).toBe("0");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-owned-data-packs__empty svg", "width")).toBe("28px");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-card__amount", "font-size")).toBe("48px");
  });

  test("drives the mall grid off the layout container, not the viewport", () => {
    // The 232px rail + 64px main padding leave ~984px for the grid at
    // a 1280px viewport, so viewport breakpoints wrap the third card.
    // The marketplace layout is a named container; the grid goes three
    // across at >= 900px of container width and one column below 560px.
    // jsdom's CSS parser does not expose @container rules, so these
    // are source assertions, in the same style as the existing
    // not.toContain checks in this file.
    expect(commerceStyles).toContain("container-type: inline-size");
    expect(commerceStyles).toContain("container-name: marketplace");
    expect(commerceStyles).toContain("@container marketplace (min-width: 900px)");
    expect(commerceStyles).toContain("@container marketplace (max-width: 559px)");
    // The viewport rules stay as fallbacks for browsers without
    // container queries.
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-grid", "grid-template-columns")).toBe("repeat(2, minmax(0, 1fr))");
    expect(mediaDeclaration(commerceStyles, WIDE_MARKETPLACE_MEDIA, ".portal-v2-shell .portal-marketplace-grid", "grid-template-columns")).toBe("repeat(3, minmax(0, 1fr))");
    // The desktop-shell layer (imported last) mirrors the queries with
    // the glass layer's long selector so they beat its viewport rules.
    const shellStyles = readFileSync(
      resolve("src/styles/portal-static-preserve/user-portal-desktop-shell.css"),
      "utf8"
    );
    expect(shellStyles).toContain("@container marketplace (min-width: 900px)");
    expect(shellStyles).toContain("@container marketplace (max-width: 559px)");
    expect(shellStyles).toContain("white-space: normal");
    // The card-head title wraps instead of truncating to "100 GB 月度…"
    // (glass layer nowrap, visible at 1280px where cards are ~315px).
    expect(shellStyles).toContain(".portal-marketplace-card__head h3");
  });

  test("gives the mall a compact header with a cyan rule and a muted subtitle", () => {
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-header h2", "border-left")).toBe("4px solid #0891b2");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-header h2", "font-size")).toBe("22px");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-header > p", "color")).toBe("#64748b");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-header__current", "display")).toBe("flex");
  });

  test("reduces card whitespace without shrinking the price or purchase target", () => {
    const card = ".portal-v2-shell .portal-marketplace-card";
    const price = ".portal-v2-shell .portal-marketplace-card__price";
    const actions = ".portal-v2-shell .portal-marketplace-card__actions";
    expect(baseDeclaration(commerceStyles, `${card} article`, "gap")).toBe("14px");
    expect(baseDeclaration(commerceStyles, price, "gap")).toBe("6px");
    expect(baseDeclaration(commerceStyles, price, "padding")).toBe("0");
    expect(baseDeclaration(commerceStyles, actions, "padding-top")).toBe("4px");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-card__amount", "font-size")).toBe("48px");
    expect(baseDeclaration(commerceStyles, `${actions} button`, "min-height")).toBe("48px");
  });



  test("renders Marketplace Notices as the frozen inline geometry and semantic states", () => {
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-marketplace-state",
      "display"
    )).toBe("flex");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-marketplace-state",
      "min-height"
    )).toBe("48px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-marketplace-state",
      "align-items"
    )).toBe("center");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-marketplace-state",
      "gap"
    )).toBe("12px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-marketplace-state",
      "border-radius"
    )).toBe("10px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-marketplace-state",
      "padding"
    )).toBe("12px 16px");

    const states = [
      ["loading", "in-progress"],
      ["empty", "closed"],
      ["unavailable", "attention"],
      ["error", "error"]
    ] as const;
    states.forEach(([state, tone]) => {
      const selector =
        `.portal-v2-shell .portal-marketplace-state[data-state="${state}"]`;
      expect(desktopDeclaration(
        commerceStyles,
        selector,
        "background"
      )).toBe(`var(--portal-notice-${tone}-bg)`);
      expect(desktopDeclaration(
        commerceStyles,
        selector,
        "border-color"
      )).toBe(`var(--portal-notice-${tone}-border)`);
      expect(desktopDeclaration(
        commerceStyles,
        selector,
        "color"
      )).toBe(`var(--portal-notice-${tone}-text)`);
    });

    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-marketplace-state .portal-notice__indicator--loading",
      "width"
    )).toBe("24px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-marketplace-state .portal-notice__marker",
      "width"
    )).toBe("10px");
  });

  test("maps all eight Coins order states to the frozen semantic surfaces", () => {
    const states = [
      ["reserved", "in-progress"],
      ["settling", "in-progress"],
      ["delivering", "in-progress"],
      ["succeeded", "successful"],
      ["delivery_failed", "error"],
      ["capture_failed", "error"],
      ["cancelled", "closed"],
      ["reconciliation_required", "attention"]
    ] as const;
    states.forEach(([state, tone]) => {
      const selector =
        `.portal-coins-dialog-theme .portal-coins-payment-status--${state}`;
      expect(desktopDeclaration(
        commerceStyles,
        selector,
        "background"
      )).toBe(`var(--portal-coins-status-${tone}-bg)`);
      expect(desktopDeclaration(
        commerceStyles,
        selector,
        "border-color"
      )).toBe(`var(--portal-coins-status-${tone}-border)`);
      expect(desktopDeclaration(
        commerceStyles,
        selector,
        "color"
      )).toBe(`var(--portal-coins-status-${tone}-text)`);
    });
  });

  test("composes Coins order status as a 560px card with Compact actions", () => {
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-payment-status",
      "width"
    )).toBe("min(560px, 100%)");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-payment-status",
      "padding"
    )).toBe("16px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-payment-status",
      "border-radius"
    )).toBe("10px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-payment-status__status",
      "gap"
    )).toBe("12px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-payment-status__actions",
      "justify-content"
    )).toBe("flex-end");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-payment-status__actions button",
      "min-height"
    )).toBe("40px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-payment-status__actions button",
      "border-radius"
    )).toBe("9px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-status-spinner",
      "width"
    )).toBe("24px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-status-marker",
      "width"
    )).toBe("10px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-dialog button.portal-coins-payment-status__action--quiet",
      "background"
    )).toBe("var(--portal-coins-action-subtle-bg)");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-dialog button.portal-coins-payment-status__action--secondary",
      "background"
    )).toBe("var(--portal-coins-action-secondary-bg)");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-dialog button.portal-coins-payment-status__action--quiet:hover:not(:disabled)",
      "background"
    )).toBe("var(--portal-coins-action-secondary-bg)");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-dialog button.portal-coins-payment-status__action--secondary:hover:not(:disabled)",
      "background"
    )).toBe("var(--portal-coins-action-subtle-bg)");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-dialog button.portal-coins-dialog__primary:disabled",
      "background"
    )).toBe("var(--portal-coins-action-disabled-bg)");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-coins-dialog-theme .portal-coins-dialog button.portal-coins-dialog__primary:disabled",
      "color"
    )).toBe("var(--portal-coins-action-disabled-text)");
  });

  test("turns off both library-backed loading indicators for reduced motion", () => {
    [
      ".portal-v2-shell .portal-marketplace-state .portal-notice__indicator--loading",
      ".portal-v2-shell .portal-marketplace-flow-state .portal-notice__indicator--loading",
      ".portal-coins-dialog-theme .portal-coins-status-spinner",
      ".portal-v2-shell .modal-backdrop .portal-recharge-status-card__spinner"
    ].forEach((selector) => {
      expect(mediaDeclaration(
        commerceStyles,
        REDUCED_MOTION_MEDIA,
        selector,
        "animation"
      )).toBe("none");
    });
  });

  test("composes the frozen 360 by 44 Orders Search Input with a leading icon and field focus ring", () => {
    const field =
      ".portal-v2-shell .portal-orders-panel .portal-order-search-field";
    const control =
      ".portal-v2-shell .portal-orders-panel .portal-order-search-control";
    expect(desktopDeclaration(
      commerceStyles,
      control,
      "gap"
    )).toBe("8px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell[data-portal-theme=\"light\"] .portal-orders-panel",
      "--portal-orders-muted"
    )).toBe("#334155");
    expect(desktopDeclaration(
      commerceStyles,
      `${control} > span:first-child`,
      "font-size"
    )).toBe("12px");
    expect(desktopDeclaration(
      commerceStyles,
      `${control} > span:first-child`,
      "line-height"
    )).toBe("16px");
    expect(desktopDeclaration(
      commerceStyles,
      field,
      "display"
    )).toBe("flex");
    expect(desktopDeclaration(
      commerceStyles,
      field,
      "width"
    )).toBe("360px");
    expect(desktopDeclaration(
      commerceStyles,
      field,
      "height"
    )).toBe("44px");
    expect(desktopDeclaration(
      commerceStyles,
      field,
      "align-items"
    )).toBe("center");
    expect(desktopDeclaration(
      commerceStyles,
      field,
      "gap"
    )).toBe("12px");
    expect(desktopDeclaration(
      commerceStyles,
      field,
      "padding"
    )).toBe("0 16px");
    expect(desktopDeclaration(
      commerceStyles,
      field,
      "border-radius"
    )).toBe("9px");
    expect(desktopDeclaration(
      commerceStyles,
      `${field} > svg`,
      "width"
    )).toBe("16px");
    expect(desktopDeclaration(
      commerceStyles,
      `${field} .portal-order-search-input`,
      "border"
    )).toBe("0");
    expect(desktopDeclaration(
      commerceStyles,
      `${field} .portal-order-search-input`,
      "background"
    )).toBe("transparent");
    expect(desktopDeclaration(
      commerceStyles,
      `${field} .portal-order-search-input`,
      "min-height"
    )).toBe("0");
    expect(desktopDeclaration(
      commerceStyles,
      `${field} .portal-order-search-input`,
      "font-size"
    )).toBe("13px");
    expect(desktopDeclaration(
      commerceStyles,
      `${field} .portal-order-search-input`,
      "font-weight"
    )).toBe("400");
    expect(desktopDeclaration(
      commerceStyles,
      `${field} .portal-order-search-input`,
      "line-height"
    )).toBe("20px");
    expect(desktopDeclaration(
      commerceStyles,
      `${field}:focus-within`,
      "outline"
    )).toBe("3px solid var(--portal-orders-focus)");
  });

  test("places balance and recharge above activity and the guide in four desktop regions", () => {
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-recharge", "display")).toBe("grid");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-recharge", "grid-template-columns")).toBe("minmax(0, 1fr)");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-recharge", "gap")).toBe("18px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-wallet-overview-content",
      "grid-template-columns"
    )).toBe("minmax(0, 1.05fr) minmax(0, 1fr)");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-wallet-overview-content",
      "grid-template-areas"
    )).toBe('"balance recharge" "activity guide"');
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-overview-content", "gap"))
      .toBe("16px");
    for (const [card, area] of [
      ["balance-card", "balance"], ["recharge", "recharge"],
      ["recent-activity", "activity"], ["guide", "guide"]
    ]) {
      expect(desktopDeclaration(commerceStyles, `.portal-v2-shell .portal-wallet-overview-content > .portal-wallet-${card}`, "grid-area"))
        .toBe(area);
    }
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-overview-content--balance-only", "grid-template-areas"))
      .toBe('"balance guide" "activity guide"');
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-balance-grid", "grid-template-columns"))
      .toBe("repeat(2, minmax(0, 1fr))");
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-balance-grid > .portal-wallet-balance-grid__spendable", "grid-column"))
      .toBe("1 / -1");
    expect(baseDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-wallet-status-grid",
      "grid-template-columns"
    )).toBe("minmax(0, 1fr)");
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-guide ol", "grid-template-columns"))
      .toBe("minmax(0, 1fr)");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-recharge .portal-recharge-offers", "grid-template-columns"))
      .toBe("repeat(3, minmax(0, 1fr))");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-balance-grid .portal-wallet-balance-grid__spendable dd", "font-size"))
      .toBe("clamp(36px, 3vw, 52px)");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-wallet-header",
      "align-items"
    )).toBe("center");
  });

  test("keeps the four desktop regions compact without changing the checkout modal", () => {
    const card = ".portal-v2-shell[data-portal-theme] .portal-commerce-layout--wallet .portal-wallet-overview-content > *";
    expect(desktopDeclaration(commerceStyles, card, "padding")).toBe("18px");
    expect(desktopDeclaration(commerceStyles, card, "border-radius")).toBe("16px");
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-overview-content > .portal-wallet-recharge", "gap"))
      .toBe("12px");
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-recharge .portal-recharge-offers", "gap"))
      .toBe("10px");
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-recharge .portal-recharge-offers li", "padding"))
      .toBe("12px");
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-recharge .portal-recharge-offers button", "min-height"))
      .toBe("36px");
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-guide ol", "gap"))
      .toBe("12px");
    expect(commerceStyles).not.toContain("portal-wallet-funding-row");
  });

  test("keeps the payment summary compact and the pay action a same-background thin-line logo capsule", () => {
    const paymentIcon = ".portal-v2-shell .portal-recharge-pay-button img";
    expect(baseDeclaration(commerceStyles, paymentIcon, "background")).toBe("#ffffff");
    expect(baseDeclaration(commerceStyles, paymentIcon, "padding")).toBe("2px");
    expect(baseDeclaration(commerceStyles, paymentIcon, "border-radius")).toBe("3px");
    expect(baseDeclaration(commerceStyles, paymentIcon, "width")).toBe("22px");
    expect(baseDeclaration(commerceStyles, paymentIcon, "height")).toBe("22px");
    const capsuleLogo = ".portal-v2-shell .portal-recharge-pay-button__logo img";
    expect(baseDeclaration(commerceStyles, capsuleLogo, "width")).toBe("26px");
    expect(baseDeclaration(commerceStyles, capsuleLogo, "background")).toBe("transparent");
    expect(baseDeclaration(commerceStyles, paymentIcon, "box-sizing")).toBe("border-box");
    expect(baseDeclaration(commerceStyles, paymentIcon, "object-fit")).toBe("contain");
    expect(baseDeclaration(commerceStyles, paymentIcon, "filter")).toBe("");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .modal-backdrop .portal-recharge-checkout .portal-recharge-offer-label", "color"))
      .toBe("var(--portal-wallet-muted)");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .modal-backdrop .portal-recharge-dialog--checkout", "width"))
      .toBe("min(480px, calc(100vw - 32px))");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-recharge-checkout .portal-recharge-status-card", "grid-template-columns"))
      .toBe("32px minmax(0, 1fr)");
    expect(baseDeclaration(commerceStyles, '.portal-v2-shell[data-portal-theme] button.portal-recharge-pay-button--alipay', "background"))
      .toBe("transparent");
    expect(baseDeclaration(commerceStyles, '.portal-v2-shell[data-portal-theme] button.portal-recharge-pay-button--alipay', "border"))
      .toBe("1px solid #5b8cff");
    expect(baseDeclaration(commerceStyles, '.portal-v2-shell[data-portal-theme] button.portal-recharge-pay-button--alipay', "color"))
      .toBe("var(--portal-wallet-text)");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-recharge-checkout__qr-card", "background"))
      .toBe("transparent");
    expect(commerceStyles).not.toContain("portal-recharge-pay-button__external");
    const detailsPanel = ".portal-v2-shell .portal-recharge-checkout .portal-recharge-checkout__order-details dl";
    expect(baseDeclaration(commerceStyles, detailsPanel, "position")).toBe("absolute");
    expect(baseDeclaration(commerceStyles, detailsPanel, "border")).toBe("1px solid rgba(21, 92, 255, 0.45)");
    expect(baseDeclaration(commerceStyles, detailsPanel, "border-radius")).toBe("14px");
    expect(baseDeclaration(commerceStyles, detailsPanel, "background")).toBe("rgba(255, 255, 255, 0.97)");
    // Flipped up when the screen runs out below the trigger row:
    // bottom-anchored above it, chevron flipped with the panel.
    const detailsPanelTop = `${detailsPanel}[data-placement="top"]`;
    expect(baseDeclaration(commerceStyles, detailsPanelTop, "top")).toBe("auto");
    expect(baseDeclaration(commerceStyles, detailsPanelTop, "bottom")).toBe("calc(100% + 8px)");
    expect(baseDeclaration(commerceStyles, detailsPanelTop, "animation-name"))
      .toBe("portal-recharge-details-rise");
    expect(baseDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-recharge-checkout__chevron--open-top",
      "transform",
    )).toBe("rotate(0deg)");
    expect(baseDeclaration(commerceStyles, '.portal-v2-shell[data-portal-theme] button.portal-recharge-pay-button--alipay', "border-radius"))
      .toBe("999px");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .modal-backdrop .portal-recharge-dialog--checkout", "border-radius"))
      .toBe("16px");
    expect(baseDeclaration(commerceStyles, ".portal-coins-dialog-theme .portal-coins-dialog.portal-coins-purchase-dialog", "border-radius"))
      .toBe("16px");
  });

  test("keeps desktop recent activity on one line and scrolls complete values instead of clipping", () => {
    const table = ".portal-v2-shell .portal-wallet-ledger--overview";
    expect(desktopDeclaration(commerceStyles, ".portal-v2-shell .portal-wallet-ledger-wrap--overview", "overflow-x"))
      .toBe("auto");
    expect(desktopDeclaration(commerceStyles, table, "table-layout")).toBe("auto");
    for (const cell of ["th", "td", "time"]) {
      expect(desktopDeclaration(commerceStyles, `${table} ${cell}`, "white-space")).toBe("nowrap");
    }
    for (const [index, width] of [[1, "22%"], [2, "22%"], [3, "40%"], [4, "16%"]]) {
      expect(desktopDeclaration(commerceStyles, `${table} th:nth-child(${index})`, "width")).toBe(width);
    }
    expect(desktopDeclaration(commerceStyles, `${table} td`, "overflow-wrap")).toBe("normal");
    expect(desktopDeclaration(commerceStyles, `${table} td`, "overflow")).not.toBe("hidden");
    expect(desktopDeclaration(commerceStyles, `${table} td`, "text-overflow")).not.toBe("ellipsis");
  });

  test("keeps recent activity compact and scopes recharge colors to the actual Portal modal descendant", () => {
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-wallet-ledger--all",
      "min-width"
    )).toBe("1120px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-wallet-ledger--overview",
      "min-width"
    )).toBe("520px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-wallet-ledger--all tbody tr",
      "height"
    )).toBe("48px");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .modal-backdrop .portal-recharge-dialog",
      "--portal-wallet-text"
    )).toBe("#f0f6fc");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell[data-portal-theme=\"light\"] .modal-backdrop .portal-recharge-dialog",
      "--portal-wallet-text"
    )).toBe("#1f2937");
    expect(desktopDeclaration(
      commerceStyles,
      ".portal-v2-shell .modal-backdrop .portal-recharge-offers strong",
      "color"
    )).toBe("var(--portal-wallet-text)");
    expect(baseDeclaration(
      commerceStyles,
      ".portal-v2-shell .portal-orders-panel .portal-order-table",
      "min-width"
    )).toBe("1080px");
  });

  test("keeps Orders as one compact horizontally scrollable table at every width", () => {
    const panel = ".portal-v2-shell .portal-orders-panel";
    const table = `${panel} .portal-order-table`;
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-table-wrap`, "overflow-x")).toBe("auto");
    expect(baseDeclaration(commerceStyles, table, "display")).toBe("table");
    expect(baseDeclaration(commerceStyles, table, "table-layout")).toBe("fixed");
    expect(baseDeclaration(commerceStyles, `${table} thead`, "display")).toBe("table-header-group");
    expect(baseDeclaration(commerceStyles, `${table} tbody`, "display")).toBe("table-row-group");
    expect(baseDeclaration(commerceStyles, `${table} tr`, "display")).toBe("table-row");
    expect(baseDeclaration(commerceStyles, `${table} td`, "display")).toBe("table-cell");
    expect(baseDeclaration(commerceStyles, `${table} td::before`, "content")).toBe("none");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-summary-row > td`, "white-space")).toBe("nowrap");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-summary-row > td`, "height")).toBe("56px");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-summary-text`, "text-overflow")).toBe("ellipsis");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-summary-text`, "overflow")).toBe("hidden");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-actions`, "flex-wrap")).toBe("nowrap");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-actions button`, "white-space")).toBe("nowrap");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-actions button`, "min-height")).toBe("40px");
  });

  test("lets expanded order details wrap without changing summary-row alignment", () => {
    const panel = ".portal-v2-shell .portal-orders-panel";
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail-row > td`, "white-space")).toBe("normal");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail-grid strong`, "overflow-wrap")).toBe("anywhere");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail-grid`, "grid-template-columns")).toBe("minmax(0, 1fr) minmax(0, 1fr)");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail`, "grid-template-columns")).toBe("minmax(0, 1fr)");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail__title`, "overflow-wrap")).toBe("anywhere");
    expect(mediaDeclaration(commerceStyles, "(max-width: 720px)", `${panel} .portal-order-detail-grid`, "grid-template-columns")).toBe("minmax(0, 1fr)");
    // Orders rebuild 2026-12-11: the old meta strip (ref + type) is folded
    // into the two-column grid; the ref value still wraps anywhere, and
    // the grid keeps its two columns with per-column field stacks.
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail__field dd`, "overflow-wrap")).toBe("anywhere");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail__field`, "border-bottom")).toBe("1px solid var(--portal-orders-border)");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail__ref-text`, "overflow-wrap")).toBe("anywhere");
    expect(commerceStyles).not.toContain("portal-order-detail-meta");
    // Orders rebuild 2026-12-11: the collapsed hover tint must not restyle
    // an expanded button — on mobile the glass layer does not apply, so the
    // old greedy :hover painted the expanded button pale while its text
    // stayed white. The expanded button keeps its filled background.
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-actions .portal-order-view:hover:not(:disabled):not([data-expanded="true"])`, "background")).toBe("color-mix(in srgb, var(--portal-orders-accent) 10%, var(--portal-orders-surface))");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-actions .portal-order-view[data-expanded="true"]`, "background")).toBe("var(--portal-orders-accent)");
  });

  test("keeps empty content and opened details inside the horizontal scroll viewport", () => {
    const panel = ".portal-v2-shell .portal-orders-panel";
    const wrap = `${panel} .portal-order-table-wrap`;
    expect(baseDeclaration(commerceStyles, wrap, "container-type")).toBe("inline-size");
    expect(baseDeclaration(commerceStyles, `${wrap}[data-empty="true"]`, "overflow-x")).toBe("hidden");
    expect(baseDeclaration(commerceStyles, `${wrap}[data-empty="true"] .portal-order-table`, "min-width")).toBe("100%");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail`, "position")).toBe("sticky");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail`, "left")).toBe("0");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail`, "width")).toBe("min(100%, 100cqw)");
    expect(baseDeclaration(commerceStyles, `${panel} .portal-order-detail`, "box-sizing")).toBe("border-box");
  });

  test("redesigns the desktop shell with a blue-violet gradient backdrop and glass sidebar", () => {
    expect(desktopStyles).toContain("radial-gradient(1100px 520px at 85% -10%, rgba(124, 58, 237, 0.32), transparent 60%)");
    expect(desktopStyles).toContain("linear-gradient(180deg, #0b1030 0%, #0d1117 46%, #0a0d16 100%)");
    expect(baseDeclaration(desktopStyles, ".portal-v2-sidebar", "background")).toBe("rgba(13, 17, 23, 0.72)");
    expect(baseDeclaration(desktopStyles, ".portal-v2-logo", "background")).toBe("linear-gradient(135deg, #2563eb, #7c3aed)");
    expect(baseDeclaration(desktopStyles, ".portal-v2-shell .portal-use-nav-item.active", "background")).toBe("linear-gradient(135deg, #2563eb, #7c3aed)");
    // The light theme keeps its own flat shell background.
    expect(desktopStyles).toContain('.portal-v2-shell[data-portal-theme="light"] {');
  });

  test("gives the dashboard hero a glass card with four gradient actions", () => {
    expect(baseDeclaration(desktopStyles, ".portal-v2-hero-card", "border-radius")).toBe("20px");
    expect(baseDeclaration(desktopStyles, ".portal-v2-hero-card", "backdrop-filter")).toBe("blur(14px)");
    expect(baseDeclaration(desktopStyles, ".portal-v2-hero-action", "min-height")).toBe("44px");
    expect(baseDeclaration(desktopStyles, ".portal-v2-hero-action", "border-radius")).toBe("12px");
    expect(baseDeclaration(desktopStyles, ".portal-v2-hero-action--primary", "background")).toBe("linear-gradient(135deg, #2563eb, #7c3aed)");
    expect(baseDeclaration(desktopStyles, ".portal-v2-hero-action--primary", "color")).toBe("#ffffff");
  });

  test("redesigns the Coins dialog as a centered Liquid Glass card with a gradient primary action", () => {
    expect(baseDeclaration(commerceStyles, ".portal-coins-dialog-theme .portal-coins-dialog", "border-radius")).toBe("16px");
    expect(baseDeclaration(commerceStyles, ".portal-coins-dialog-theme .portal-coins-dialog", "backdrop-filter")).toBe("blur(18px) saturate(1.25)");
    expect(commerceStyles).toContain("--portal-coins-dialog-surface: linear-gradient(160deg, rgba(30, 41, 82, 0.94), rgba(22, 27, 34, 0.97))");
    expect(commerceStyles).toContain("linear-gradient(135deg, #2563eb, #7c3aed)");
    // The disabled primary stays on the frozen token (covered above); the
    // enabled primary is the only gradient action.
    expect(baseDeclaration(commerceStyles, ".portal-coins-dialog-theme .portal-coins-dialog button.portal-coins-dialog__secondary", "border-color")).toBe("var(--portal-coins-dialog-accent)");
  });

  test("marks the current plan card as selected without changing frozen card geometry", () => {
    expect(commerceStyles).toContain(".portal-v2-shell .portal-marketplace-card--current article");
    expect(commerceStyles).toContain("border-color: #7c5cff");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-card article", "border-radius")).toBe("18px");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-card article", "padding")).toBe("20px");
  });

  test("gives Marketplace and Wallet cards the same blue-violet glass tokens", () => {
    expect(commerceStyles).toContain("--portal-commerce-primary: linear-gradient(135deg, #2563eb, #7c3aed)");
    expect(commerceStyles).toContain("--portal-commerce-surface-raised: linear-gradient(160deg, rgba(30, 41, 82, 0.5), rgba(22, 27, 34, 0.94))");
    expect(commerceStyles).toContain("--portal-wallet-surface: linear-gradient(160deg, rgba(30, 41, 82, 0.5), rgba(22, 27, 34, 0.94))");
    // Frozen declarations still reference the tokens, not literal values.
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-card__actions button.portal-marketplace-card__purchase", "background")).toBe("var(--portal-commerce-primary)");
    expect(baseDeclaration(commerceStyles, ".portal-v2-shell .portal-marketplace-card article", "background")).toBe("var(--portal-commerce-surface-raised)");
  });

  test("gives the four wallet balance cards stronger blur with a more transparent panel", () => {
    const walletCards = [
      ".portal-wallet-balance-card",
      ".portal-wallet-recharge",
      ".portal-wallet-recent-activity",
      ".portal-wallet-guide",
    ];
    for (const card of walletCards) {
      const selector = `.portal-v2-shell.portal-v2-shell--web .portal-commerce-layout--wallet ${card}`;
      expect(desktopDeclaration(glassStyles, selector, "backdrop-filter")).toBe("blur(16px) saturate(150%)");
      expect(desktopDeclaration(glassStyles, selector, "background")).toBe(
        "linear-gradient(135deg, rgba(255, 255, 255, 0.55), rgba(240, 244, 255, 0.38) 55%, rgba(232, 226, 255, 0.44))"
      );
    }
  });
});
