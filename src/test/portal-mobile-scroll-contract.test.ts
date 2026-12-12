import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const desktopCss = readFileSync(
  resolve("src/styles/portal-static-preserve/user-portal-desktop.css"),
  "utf8"
);
const webIndexHtml = readFileSync(resolve("portal-web/index.html"), "utf8");
const portalIndexHtml = readFileSync(resolve("portal/index.html"), "utf8");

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

const MOBILE = "(max-width: 720px)";

function viewportMeta(html: string) {
  const match = /<meta name="viewport" content="([^"]*)"/u.exec(html);
  return match ? match[1] : "";
}

describe("portal mobile scroll contract", () => {
  test("bottom nav fits all six items in one row", () => {
    // The sidebar groups are display: contents, so the six nav items are
    // the grid's direct children. Five columns wrapped the sixth item
    // ("订阅使用指南") onto a second row below the fixed bar's viewport edge.
    expect(
      declaration(desktopCss, ".portal-v2-shell .portal-use-nav", "grid-template-columns", MOBILE)
    ).toBe("repeat(6, minmax(0, 1fr))");
  });

  test("shell clips horizontal overflow without becoming a scroll container", () => {
    // overflow-x: hidden computes overflow-y to auto, which turns the
    // shell into a scroll container and silently breaks the sticky
    // topbar (it scrolls away with the page). clip keeps the clipping
    // without creating a scroll container.
    expect(
      declaration(desktopCss, ".portal-v2-shell", "overflow-x", MOBILE)
    ).toBe("clip");
  });

  test("sticky topbar sticks at the top safe-area inset", () => {
    expect(
      declaration(desktopCss, ".portal-v2-topbar", "top", MOBILE)
    ).toBe("env(safe-area-inset-top)");
    expect(
      declaration(desktopCss, ".portal-v2-topbar", "position", MOBILE)
    ).toBe("sticky");
  });

  test("main reserves the top safe-area inset (and the payment flow too)", () => {
    expect(
      declaration(desktopCss, ".portal-v2-main", "padding", MOBILE)
    ).toContain("env(safe-area-inset-top)");
    expect(
      declaration(desktopCss, ".portal-v2-main-payment", "padding-top", MOBILE)
    ).toBe("calc(16px + env(safe-area-inset-top))");
  });

  test("main reserves nav height + bottom safe area + visual gap", () => {
    expect(
      declaration(desktopCss, ".portal-v2-main", "padding", MOBILE)
    ).toContain("calc(106px + env(safe-area-inset-bottom))");
  });

  test("fixed bottom nav carries no backdrop blur on mobile", () => {
    // The base sidebar rule leaves blur(14px) on; the mobile bar's
    // background is opaque, so the blur is invisible but still forces
    // backdrop compositing on every scroll frame.
    expect(
      declaration(desktopCss, ".portal-v2-sidebar", "backdrop-filter", MOBILE)
    ).toBe("none");
    expect(
      declaration(desktopCss, ".portal-v2-sidebar", "-webkit-backdrop-filter", MOBILE)
    ).toBe("none");
  });

  test("both entries opt into the iOS safe area", () => {
    // Without viewport-fit=cover, env(safe-area-inset-*) is 0 on iOS and
    // the fixed bottom nav / page padding ignore the Home Indicator.
    expect(viewportMeta(webIndexHtml)).toContain("viewport-fit=cover");
    expect(viewportMeta(portalIndexHtml)).toContain("viewport-fit=cover");
  });
});
