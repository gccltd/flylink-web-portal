import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const shellStyles = readFileSync(
  resolve("src/styles/portal-static-preserve/user-portal-desktop-shell.css"),
  "utf8"
);
const preserveCss = readFileSync(resolve("src/portal-static-preserve.css"), "utf8");
const pageSource = readFileSync(
  resolve("src/features/user-portal/user-portal-page.tsx"),
  "utf8"
);
const startCardSource = readFileSync(
  resolve("src/features/user-portal/dashboard/dashboard-start-card.tsx"),
  "utf8"
);

function normalizedSelectors(rule: CSSStyleRule) {
  return rule.selectorText
    .split(",")
    .map((selector) => selector.replace(/\s+/g, " ").trim());
}

function collectRules(css: string) {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  try {
    return Array.from(style.sheet?.cssRules ?? []);
  } finally {
    style.remove();
  }
}

// Last matching declaration wins, mirroring the cascade. Media rules match
// when their condition equals the given condition (whitespace-normalized).
function declaration(
  css: string,
  selector: string,
  property: string,
  mediaCondition?: string
) {
  let value = "";
  const norm = (text: string) => text.replace(/\s+/g, " ").trim();
  const scan = (rules: CSSRuleList | readonly CSSRule[]) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSMediaRule) {
        if (!mediaCondition || norm(rule.conditionText) === norm(mediaCondition)) {
          scan(rule.cssRules);
        }
      } else if (
        rule instanceof CSSStyleRule
        && normalizedSelectors(rule).includes(selector)
      ) {
        value = rule.style.getPropertyValue(property).trim() || value;
      }
    }
  };
  scan(collectRules(css));
  return value;
}

const SHELL = ".portal-v2-shell.portal-v2-shell--web";
const LIGHT = ".portal-v2-shell.portal-v2-shell--web[data-portal-theme=\"light\"]";

describe("portal desktop shell contract (Yi light theme 2026-12-12)", () => {
  test("is imported last so it overrides the earlier glass layers", () => {
    const shellImport = "@import \"./styles/portal-static-preserve/user-portal-desktop-shell.css\";";
    const glassImport = "@import \"./styles/portal-static-preserve/user-portal-glass-3pages.css\";";
    expect(preserveCss).toContain(shellImport);
    expect(preserveCss).toContain(glassImport);
    // The shell must come after the glass-3pages layer, or the glass
    // per-view :has rules win the topbar and panels on those views.
    expect(preserveCss.indexOf(shellImport)).toBeGreaterThan(
      preserveCss.indexOf(glassImport)
    );
    expect(preserveCss.indexOf(shellImport)).toBeGreaterThan(
      preserveCss.indexOf("@import \"./styles/ads-consent.css\";")
    );
  });

  test("makes the shell full-screen with no outer chrome", () => {
    expect(declaration(shellStyles, SHELL, "height", "(min-width: 721px)")).toBe("100dvh");
    expect(declaration(shellStyles, SHELL, "background", "(min-width: 721px)")).toBe("var(--portal-bg-secondary)");
    // The older layers paint the shell through theme-scoped :has rules
    // (0,5,0); the new file must mirror them or the old gradient wins.
    expect(declaration(shellStyles, `${LIGHT}:has(.portal-v2-dashboard-column)`, "background-color", "(min-width: 721px)")).toBe("var(--portal-bg-secondary)");
    expect(declaration(shellStyles, `${LIGHT}:has(.portal-v2-dashboard-column)`, "background-image", "(min-width: 721px)")).toBe("none");
    expect(declaration(shellStyles, `${SHELL}[data-portal-theme="dark"]:has(.portal-v2-dashboard-column)`, "background-color", "(min-width: 721px)")).toBe("var(--portal-bg-secondary)");
    expect(declaration(shellStyles, `${SHELL}[data-portal-theme="dark"]:has(.portal-v2-dashboard-column)`, "background-image", "(min-width: 721px)")).toBe("none");
    expect(declaration(shellStyles, SHELL, "overflow", "(min-width: 721px)")).toBe("hidden");
    expect(declaration(shellStyles, SHELL, "border-radius", "(min-width: 721px)")).toBe("0");
    expect(declaration(shellStyles, SHELL, "margin", "(min-width: 721px)")).toBe("0");
    expect(declaration(shellStyles, SHELL, "grid-template-columns", "(min-width: 721px)"))
      .toBe("var(--desktop-shell-rail) minmax(0, 1fr)");
    expect(declaration(shellStyles, SHELL, "--desktop-shell-rail", "(min-width: 721px)")).toBe("232px");
  });

  test("paints a light rail with selected state and no blur", () => {
    expect(declaration(shellStyles, `${SHELL} .portal-v2-sidebar`, "background", "(min-width: 721px)")).toBe("var(--portal-bg-nav)");
    // The older layers paint the rail through theme-scoped rules (0,4,0);
    // the new file must mirror them or the purple gradient wins.
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-sidebar`, "background", "(min-width: 721px)")).toBe("var(--portal-bg-nav)");
    expect(declaration(shellStyles, `${SHELL}[data-portal-theme="dark"] .portal-v2-sidebar`, "background", "(min-width: 721px)")).toBe("var(--portal-bg-nav)");
    expect(declaration(shellStyles, `${SHELL} .portal-v2-sidebar`, "backdrop-filter", "(min-width: 721px)")).toBe("none");
    expect(declaration(shellStyles, `${SHELL} .portal-v2-sidebar`, "border-radius", "(min-width: 721px)")).toBe("0");
    expect(declaration(shellStyles, `${SHELL} .portal-sidebar-brand`, "min-height", "(min-width: 721px)")).toBe("var(--portal-header-height)");
    expect(declaration(shellStyles, `${SHELL} .portal-use-nav-item`, "min-height", "(min-width: 721px)")).toBe("var(--portal-nav-item-height)");
    expect(declaration(shellStyles, `${SHELL} .portal-use-nav-item`, "border-radius", "(min-width: 721px)")).toBe("var(--portal-radius-control)");
    expect(declaration(shellStyles, `${SHELL} .portal-use-nav-item.active`, "background", "(min-width: 721px)"))
      .toBe("var(--portal-bg-selected)");
    expect(declaration(shellStyles, `${SHELL} .portal-use-nav-item.active`, "box-shadow", "(min-width: 721px)"))
      .toContain("var(--portal-brand)");
  });

  test("keeps the header white, 68px, fixed beside the rail", () => {
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-topbar`, "height", "(min-width: 721px)")).toBe("68px");
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-topbar`, "background", "(min-width: 721px)")).toBe("#fff");
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-topbar`, "position", "(min-width: 721px)")).toBe("fixed");
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-topbar`, "border-bottom", "(min-width: 721px)")).toBe("1px solid var(--portal-divider)");
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-topbar`, "backdrop-filter", "(min-width: 721px)")).toBe("none");
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-topbar`, "left", "(min-width: 721px)")).toBe("var(--desktop-shell-rail)");
  });

  test("gives the main region a single thin scrollbar and no fixed background", () => {
    const main = `${SHELL} > .portal-v2-main`;
    expect(declaration(shellStyles, main, "overflow-y", "(min-width: 721px)")).toBe("auto");
    expect(declaration(shellStyles, main, "overflow-x", "(min-width: 721px)")).toBe("hidden");
    expect(declaration(shellStyles, main, "padding", "(min-width: 721px)")).toBe("88px 32px 28px");
    expect(declaration(shellStyles, main, "background-color", "(min-width: 721px)")).toBe("var(--portal-bg-secondary)");
    expect(declaration(shellStyles, main, "background-attachment", "(min-width: 721px)")).toBe("scroll");
    expect(declaration(shellStyles, main, "scrollbar-color", "(min-width: 721px)")).toBe("#c3d2e4 transparent");
    expect(declaration(shellStyles, `${main}::-webkit-scrollbar`, "width", "(min-width: 721px)")).toBe("8px");
    // Column flex + footer margin-top:auto keeps the footer links in
    // the bottom area on short pages (Yi, 2026-12-14).
    expect(declaration(shellStyles, main, "display", "(min-width: 721px)")).toBe("flex");
    expect(declaration(shellStyles, main, "flex-direction", "(min-width: 721px)")).toBe("column");
    const consentStyles = readFileSync(resolve("src/styles/ads-consent.css"), "utf8");
    expect(declaration(consentStyles, ".portal-consent-footer", "margin-top")).toBe("auto");
  });

  test("renders the overview hero white with a brand primary action", () => {
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-hero-card`, "background", "(min-width: 721px)")).toBe("#fff");
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-hero-card`, "border-radius", "(min-width: 721px)")).toBe("18px");
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-hero-card`, "backdrop-filter", "(min-width: 721px)")).toBe("none");
    expect(declaration(shellStyles, `${SHELL} .portal-v2-hero-action`, "min-height", "(min-width: 721px)")).toBe("48px");
    expect(declaration(shellStyles, `${SHELL} .portal-v2-hero-action--primary`, "background", "(min-width: 721px)"))
      .toBe("var(--portal-brand)");
    // The dark secondary rule is (0,4,0) and would swallow the plain
    // primary gradient; the dark primary must be restated at that level.
    expect(declaration(shellStyles, `${SHELL}[data-portal-theme="dark"] .portal-v2-hero-action--primary`, "background", "(min-width: 721px)"))
      .toBe("var(--portal-brand)");
    expect(declaration(shellStyles, `${SHELL} .portal-traffic-meter span`, "background", "(min-width: 721px)"))
      .toBe("var(--portal-brand)");
  });

  test("keeps the greeting flat with no gradient band", () => {
    expect(declaration(shellStyles, `${SHELL} .portal-v2-greeting`, "background", "(min-width: 721px)")).toBe("transparent");
    expect(declaration(shellStyles, `${SHELL}:has(.portal-v2-dashboard-column) .portal-v2-greeting`, "background", "(min-width: 721px)")).toBe("transparent");
  });

  test("flattens the commerce views the same way as the dashboard", () => {
    const market = `${SHELL}:has(.portal-commerce-layout--marketplace)`;
    expect(declaration(shellStyles, market, "background-color", "(min-width: 721px)")).toBe("var(--portal-bg-secondary)");
    expect(declaration(shellStyles, market, "background-image", "(min-width: 721px)")).toBe("none");
    expect(declaration(shellStyles, `${market} .portal-v2-topbar`, "background", "(min-width: 721px)")).toBe("#fff");
    expect(declaration(shellStyles, `${market} .portal-v2-topbar`, "border-radius", "(min-width: 721px)")).toBe("0");
    expect(declaration(shellStyles, `${market} .portal-v2-topbar`, "backdrop-filter", "(min-width: 721px)")).toBe("none");
    expect(declaration(shellStyles, `${LIGHT} .portal-orders-panel`, "background", "(min-width: 721px)")).toBe("#fff");
    expect(declaration(shellStyles, `${LIGHT} .portal-orders-panel`, "backdrop-filter", "(min-width: 721px)")).toBe("none");
    expect(declaration(shellStyles, `${LIGHT} .portal-commerce-layout--wallet .portal-wallet-balance-card`, "background", "(min-width: 721px)")).toBe("#fff");
    expect(declaration(shellStyles, `${LIGHT} .portal-commerce-layout--wallet .portal-wallet-balance-card`, "backdrop-filter", "(min-width: 721px)")).toBe("none");
    expect(declaration(shellStyles, `${SHELL} .portal-commerce-layout--marketplace .portal-marketplace-card__purchase`, "background", "(min-width: 721px)"))
      .toBe("var(--portal-brand)");
  });

  test("renders dashboard panels white with light borders", () => {
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-dashboard-orders`, "background", "(min-width: 721px)")).toBe("#fff");
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-dashboard-orders`, "border", "(min-width: 721px)")).toBe("1px solid var(--portal-divider)");
    expect(declaration(shellStyles, `${LIGHT} .portal-v2-dashboard-orders`, "backdrop-filter", "(min-width: 721px)")).toBe("none");
  });

  test("keeps the subscription QR in a solid white container and clients on white cards", () => {
    expect(declaration(shellStyles, `${SHELL} .portal-subscription-qr-image`, "background", "(min-width: 721px)")).toBe("#fff");
    expect(declaration(shellStyles, `${SHELL} .portal-subscription-client`, "background", "(min-width: 721px)")).toBe("#fff");
    expect(declaration(shellStyles, `${SHELL} .portal-subscription-action.primary`, "background", "(min-width: 721px)"))
      .toBe("var(--portal-brand)");
  });

  test("paints recent-order status pills by business meaning", () => {
    expect(declaration(shellStyles, `${SHELL} .portal-order-status.active`, "background", "(min-width: 721px)")).toBe("#e7f7ee");
    expect(declaration(shellStyles, `${SHELL} .portal-order-status.pending`, "background", "(min-width: 721px)")).toBe("#fff4e0");
    expect(declaration(shellStyles, `${SHELL} .portal-order-status.attention`, "background", "(min-width: 721px)")).toBe("#fff1e8");
    expect(declaration(shellStyles, `${SHELL} .portal-order-status.closed`, "background", "(min-width: 721px)")).toBe("#eef2f6");
  });

  test("collapses the rail to an icon rail with tooltips on narrow desktops", () => {
    const narrow = "(min-width: 721px) and (max-width: 1100px)";
    expect(declaration(shellStyles, SHELL, "--desktop-shell-rail", narrow)).toBe("72px");
    expect(declaration(shellStyles, SHELL, "grid-template-columns", narrow)).toBe("72px minmax(0, 1fr)");
    expect(shellStyles).toContain("content: attr(aria-label)");
    expect(declaration(shellStyles, `${SHELL} .portal-v2-dashboard-grid:not(.usage)`, "grid-template-columns", narrow))
      .toBe("minmax(0, 1fr)");
  });

  test("keeps two dashboard columns on wide screens", () => {
    expect(declaration(shellStyles, `${SHELL} .portal-v2-dashboard-grid:not(.usage)`, "grid-template-columns", "(min-width: 1101px)"))
      .toBe("minmax(0, 0.9fr) minmax(0, 1.1fr)");
  });

  test("bans purple gradients, heavy blur and fixed attachment in the new shell", () => {
    for (const banned of ["#7c3aed", "#7638e9", "#8a40df", "#a65ef4", "#7433e8", "124, 58, 237", "#142b46", "#0b93b8", "#22c8e0", "#25d4e8"]) {
      expect(shellStyles).not.toContain(banned);
    }
    expect(shellStyles).not.toContain("backdrop-filter: blur");
    expect(shellStyles).not.toContain("-webkit-backdrop-filter: blur");
    expect(shellStyles).not.toContain("background-attachment: fixed");
    expect(shellStyles).not.toContain("scroll-behavior: smooth");
  });

  test("groups the sidebar navigation into three concept groups", () => {
    expect(pageSource).toContain("id: \"workspace\"");
    expect(pageSource).toContain("zh: \"工作台\"");
    expect(pageSource).toContain("id: \"subscription-assets\"");
    expect(pageSource).toContain("zh: \"订阅与资产\"");
    expect(pageSource).toContain("id: \"referrals-help\"");
    expect(pageSource).toContain("zh: \"推广与帮助\"");
    expect(pageSource).toContain("itemIds: [\"dashboard\"]");
    expect(pageSource).toContain("itemIds: [\"marketplace\", \"wallet\", \"redeem\"]");
    // Support left the nav (2026-12-12): robot button summons the popup.
    expect(pageSource).toContain("itemIds: [\"referrals\", \"start\"]");
    expect(pageSource).toContain("PortalSupportRobotButton");
  });

  test("gives the recommended card a text-plus-illustration layout", () => {
    expect(startCardSource).toContain("portal-v2-start-body");
    expect(startCardSource).toContain("portal-v2-start-illustration");
    expect(startCardSource).toContain("portal-brand-robot.webp");
    expect(shellStyles).toContain(".portal-v2-start-illustration");
  });
});
