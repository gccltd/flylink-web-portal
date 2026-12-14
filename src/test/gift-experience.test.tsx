import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { GiftOpeningExperience } from "../features/gift-experience/GiftOpeningExperience";
import {
  GIFT_EXPERIENCE_THEMES,
  GIFT_EXPERIENCE_TIMELINE,
  resolveGiftExperience,
} from "../features/gift-experience/gift-experience-config";

// jsdom has no WebGL2, so the component exercises the WebP fallback
// path here; the GL path is covered by the Playwright gift specs.

afterEach(() => { cleanup(); vi.clearAllMocks(); document.body.style.overflow = ""; });

test("P2 mapping: backend snapshot ids map to Nova themes, ids unchanged", () => {
  expect(resolveGiftExperience({
    payload: { snapshot: { themeId: "tech-future", themeVersion: "v1", packagingId: "tech-hologram" } },
  }).config.novaTheme).toBe("tech");
  expect(resolveGiftExperience({
    payload: { snapshot: { themeId: "cute-flink", themeVersion: "v1", packagingId: "cute-robot" } },
  }).config).toMatchObject({ novaTheme: "pink", packagingId: "cute-robot", soundTheme: "pink" });
  expect(resolveGiftExperience({
    payload: { redemption: { snapshot: { themeId: "black-gold", themeVersion: 1, packagingId: "blackgold-box" } } },
  }).config).toMatchObject({ novaTheme: "gold", engineIndex: 2 });
  // Explicit props win; mismatched packaging falls back to the theme's own.
  expect(resolveGiftExperience({ theme: "cute-flink", packaging: "blackgold-box" }).snapshot)
    .toMatchObject({ themeId: "cute-flink", packagingId: "cute-robot" });
  // Unknown/missing snapshot -> default tech, never throws (history-safe).
  for (const payload of [null, undefined, {}, { themeId: "neon-2099" }, 42]) {
    expect(resolveGiftExperience({ payload }).config.novaTheme).toBe("tech");
    expect(resolveGiftExperience({ payload }).snapshot.isFallback).toBe(true);
  }
  // Every theme ships its Nova WebP fallback pair.
  for (const config of Object.values(GIFT_EXPERIENCE_THEMES)) {
    expect(config.fallbackWebp.base).toContain(`snap-${config.novaTheme}-base.webp`);
    expect(config.fallbackWebp.lid).toContain(`snap-${config.novaTheme}-lid.webp`);
  }
});

test("timeline: celebration fully fades before the card settles", () => {
  expect(GIFT_EXPERIENCE_TIMELINE.celebrationFadeEnd)
    .toBeLessThan(GIFT_EXPERIENCE_TIMELINE.cardSettle);
  expect(GIFT_EXPERIENCE_TIMELINE.lidBlast).toBe(0.86);
  expect(GIFT_EXPERIENCE_TIMELINE.completeAt).toBeGreaterThan(GIFT_EXPERIENCE_TIMELINE.cardSettle);
});

test("preview mode: dynamic reward, skip completes once, replay + continue", () => {
  const onComplete = vi.fn();
  const onExit = vi.fn();
  const { container } = render(
    <GiftOpeningExperience
      locale="zh"
      theme={{ themeId: "cute-flink", themeVersion: "v1", packagingId: "cute-robot", isFallback: false }}
      reward={{ headline: "500 Coins", detail: "萌系礼包", badge: "登录后领取" }}
      mode="preview"
      onComplete={onComplete}
      onExit={onExit}
    />,
  );
  const stage = container.querySelector(".gift-experience");
  expect(stage).toHaveAttribute("data-theme", "cute-flink");
  expect(stage).toHaveAttribute("data-packaging", "cute-robot");
  expect(stage).toHaveAttribute("data-nova-theme", "pink");
  expect(stage).toHaveAttribute("data-mode", "preview");
  expect(stage).toHaveAttribute("data-fallback", "webp");
  expect(stage).toHaveAttribute("data-sound", "off"); // default muted
  // WebP packaging frames for the snapshot theme.
  const imgs = [...container.querySelectorAll(".gift-experience__fallback-box img")]
    .map((img) => img.getAttribute("src"));
  expect(imgs).toEqual([
    "/assets/gift-experience/snap-pink-base.webp",
    "/assets/gift-experience/snap-pink-lid.webp",
  ]);
  // Dynamic face value, brand line only, no baked 50GB, no theme name on card.
  const card = container.querySelector(".portal-giftcard-theme-card");
  expect(card?.textContent).toContain("500 Coins");
  expect(card?.textContent).not.toContain("50GB");
  expect(card?.getAttribute("aria-label")).toBe("Flink 礼品卡");

  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  expect(stage).toHaveAttribute("data-phase", "opening");
  fireEvent.click(screen.getByRole("button", { name: "跳过动画" }));
  expect(stage).toHaveAttribute("data-phase", "opened");
  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "跳过动画" })).not.toBeInTheDocument();

  // Replay runs a fresh cycle and completes again.
  fireEvent.click(screen.getByRole("button", { name: "重新播放" }));
  expect(stage).toHaveAttribute("data-phase", "opening");
  fireEvent.click(screen.getByRole("button", { name: "跳过动画" }));
  expect(onComplete).toHaveBeenCalledTimes(2);

  fireEvent.click(screen.getByRole("button", { name: "继续领取" }));
  expect(onExit).toHaveBeenCalledTimes(1);
  expect(container.querySelector(".gift-experience")).toBeNull();
});

test("claim-success mode auto-plays and offers continue; replay mode shows exit", () => {
  const onComplete = vi.fn();
  const { container, unmount } = render(
    <GiftOpeningExperience
      locale="en"
      theme="black-gold"
      reward={{ headline: "50GB/mo · 30 days", detail: "Premium plan" }}
      mode="claim-success"
      onComplete={onComplete}
      onExit={vi.fn()}
    />,
  );
  const stage = container.querySelector(".gift-experience");
  expect(stage).toHaveAttribute("data-nova-theme", "gold");
  expect(stage).toHaveAttribute("data-phase", "opening"); // auto-play
  fireEvent.click(screen.getByRole("button", { name: "Skip animation" }));
  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Replay" })).toBeInTheDocument();
  unmount();

  const onExit = vi.fn();
  render(
    <GiftOpeningExperience
      locale="zh"
      reward={{ headline: "100 Coins" }}
      mode="replay"
      onExit={onExit}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(onExit).toHaveBeenCalledTimes(1);
});

test("sound toggle: default muted, enable is best-effort without WebAudio", async () => {
  const { container } = render(
    <GiftOpeningExperience locale="zh" reward={{ headline: "100 Coins" }} mode="preview" />,
  );
  const toggle = screen.getByRole("button", { name: "音效" });
  expect(toggle).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(toggle);
  // jsdom has no AudioContext: enable() returns false, stays muted,
  // and the opening is never blocked by sound.
  await vi.waitFor(() => expect(toggle).toHaveAttribute("aria-pressed", "false"));
  expect(container.querySelector(".gift-experience")).toHaveAttribute("data-sound", "off");
  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  fireEvent.click(screen.getByRole("button", { name: "跳过动画" }));
  expect(container.querySelector(".gift-experience")).toHaveAttribute("data-phase", "opened");
});

test("lifecycle: StrictMode double-mount completes once; unmount restores scroll", () => {
  const onComplete = vi.fn();
  const { container, unmount } = render(
    <StrictMode>
      <GiftOpeningExperience
        locale="zh"
        reward={{ headline: "100 Coins" }}
        mode="preview"
        onComplete={onComplete}
      />
    </StrictMode>,
  );
  expect(container.querySelectorAll(".gift-experience")).toHaveLength(1);
  expect(document.body.style.overflow).toBe("hidden");
  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  fireEvent.click(screen.getByRole("button", { name: "跳过动画" }));
  expect(onComplete).toHaveBeenCalledTimes(1);
  unmount();
  expect(document.body.style.overflow).toBe("");
  expect(container.querySelector(".gift-experience")).toBeNull();
});

test("reduced motion: opening settles immediately on the dynamic card", () => {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
    onchange: null,
  })) as never;
  try {
    const onComplete = vi.fn();
    const { container } = render(
      <GiftOpeningExperience
        locale="zh"
        theme="tech-future"
        reward={{ headline: "200 Coins" }}
        mode="preview"
        onComplete={onComplete}
      />,
    );
    expect(container.querySelector(".gift-experience"))
      .toHaveAttribute("data-fallback", "reduced");
    fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
    expect(container.querySelector(".gift-experience"))
      .toHaveAttribute("data-phase", "opened");
    expect(onComplete).toHaveBeenCalledTimes(1);
  } finally {
    window.matchMedia = original;
  }
});
