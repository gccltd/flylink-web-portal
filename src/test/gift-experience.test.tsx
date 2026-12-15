import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GiftOpeningExperience } from "../features/gift-experience/GiftOpeningExperience";
import {
  GIFT_EXPERIENCE_THEMES,
  GIFT_EXPERIENCE_TIMELINE,
  resolveGiftExperience,
} from "../features/gift-experience/gift-experience-config";

// jsdom has no WebGL2, so the component exercises the WebP fallback
// path here; the GL path is covered by the Playwright gift specs.

beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.style.overflow = "";
});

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

test("preview mode: box click opens, no capsule/skip/replay/back buttons, exit via X", () => {
  vi.useFakeTimers();
  const onComplete = vi.fn();
  const onExit = vi.fn();
  render(
    <GiftOpeningExperience
      locale="zh"
      theme={{ themeId: "cute-flink", themeVersion: "v1", packagingId: "cute-robot", isFallback: false }}
      reward={{ headline: "500 Coins", detail: "萌系礼包", badge: "登录后领取" }}
      mode="preview"
      onComplete={onComplete}
      onExit={onExit}
    />,
  );
  const stage = document.querySelector(".gift-experience");
  expect(stage).toHaveAttribute("data-theme", "cute-flink");
  expect(stage).toHaveAttribute("data-packaging", "cute-robot");
  expect(stage).toHaveAttribute("data-nova-theme", "pink");
  expect(stage).toHaveAttribute("data-mode", "preview");
  expect(stage).toHaveAttribute("data-fallback", "webp");
  expect(stage).toHaveAttribute("data-sound", "off"); // default muted
  // WebP packaging frames for the snapshot theme.
  const imgs = [...document.querySelectorAll(".gift-experience__fallback-box img")]
    .map((img) => img.getAttribute("src"));
  expect(imgs).toEqual([
    "/assets/gift-experience/snap-pink-base.webp",
    "/assets/gift-experience/snap-pink-lid.webp",
  ]);
  // Dynamic face value, brand line only, no baked 50GB, no theme name on card.
  const card = document.querySelector(".portal-giftcard-theme-card");
  expect(card?.textContent).toContain("500 Coins");
  expect(card?.textContent).not.toContain("50GB");
  expect(card?.getAttribute("aria-label")).toBe("Flink 礼品卡");

  // No capsule open button and no skip button: the box itself opens.
  expect(screen.queryByText("开启礼盒")).toBeNull();
  expect(screen.getByText("点击礼盒开启")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  expect(stage).toHaveAttribute("data-phase", "opening");
  expect(screen.queryByRole("button", { name: "跳过动画" })).toBeNull();
  act(() => vi.advanceTimersByTime(1600));
  expect(stage).toHaveAttribute("data-phase", "opened");
  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "跳过动画" })).not.toBeInTheDocument();

  // No replay/back/continue dock button in any mode; exit is the X.
  expect(screen.queryByRole("button", { name: "重新播放" })).toBeNull();
  expect(screen.queryByRole("button", { name: "返回" })).toBeNull();
  expect(screen.queryByRole("button", { name: "继续领取" })).toBeNull();
  expect(onComplete).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(onExit).toHaveBeenCalledTimes(1);
  expect(document.querySelector(".gift-experience")).toBeNull();
});

test("mall preview: no back/replay dock buttons, exit via X", () => {
  vi.useFakeTimers();
  const onExit = vi.fn();
  render(
    <GiftOpeningExperience
      locale="zh"
      reward={{ headline: "黑金商务" }}
      mode="preview"
      onExit={onExit}
      artOnlyFace
      showExit
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  act(() => vi.advanceTimersByTime(1600));
  expect(screen.queryByRole("button", { name: "返回" })).toBeNull();
  expect(screen.queryByRole("button", { name: "重新播放" })).toBeNull();
  // Art-only preview: original Nova face, no dynamic text cover.
  expect(document.querySelector(".gift-experience__fallback-art")).not.toBeNull();
  // No center placeholder icon / face text overlay before the box opens.
  expect(document.querySelector(".portal-giftcard-unbox__placeholder")).toBeNull();
  expect(document.querySelector(".portal-giftcard-unbox__sr-face")).toBeNull();
  expect(screen.queryByText("黑金商务")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(onExit).toHaveBeenCalledTimes(1);
});

test("opened actions stay in the stage; no replay button", () => {
  vi.useFakeTimers();
  const claim = vi.fn();
  const onExit = vi.fn();
  const onComplete = vi.fn();
  render(
    <GiftOpeningExperience
      locale="zh"
      reward={{ headline: "500 Coins" }}
      openedActions={<button onClick={claim}>登录领取</button>}
      onComplete={onComplete}
      onExit={onExit}
    />,
  );
  const stage = screen.getByRole("group", { name: "Flink 礼品卡" });
  expect(screen.queryByText("登录领取")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  act(() => vi.advanceTimersByTime(1600));
  expect(stage).toContainElement(screen.getByText("登录领取"));
  expect(screen.queryByText("继续领取")).toBeNull();
  expect(screen.queryByText("重新播放")).toBeNull();
  expect(stage).toHaveAttribute("data-phase", "opened");
  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(claim).not.toHaveBeenCalled();
  expect(onExit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("登录领取"));
  expect(claim).toHaveBeenCalledTimes(1);
});

test("unmount restores scrolling and exits only the stage's own native fullscreen", () => {
  document.body.style.overflow = "auto";
  const exit = vi.fn(async () => {});
  const view = () => render(<GiftOpeningExperience locale="zh" reward={{ headline: "50 GB" }} />);
  const first = view();
  const stage = screen.getByRole("group", { name: "Flink 礼品卡" });
  Object.defineProperties(document, {
    fullscreenElement: { value: stage, configurable: true },
    exitFullscreen: { value: exit, configurable: true },
  });
  try {
    expect(document.body.style.overflow).toBe("hidden");
    first.unmount();
    expect(exit).toHaveBeenCalledTimes(1);
    expect(document.body.style.overflow).toBe("auto");
    Object.defineProperty(document, "fullscreenElement", { value: document.body });
    view().unmount();
    expect(exit).toHaveBeenCalledTimes(1);
  } finally {
    Reflect.deleteProperty(document, "fullscreenElement");
    Reflect.deleteProperty(document, "exitFullscreen");
  }
});

test("WebGL loss during opening reveals a static card and finishes exactly once", async () => {
  const onComplete = vi.fn();
  const dispose = vi.fn();
  const play = vi.fn();
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue({} as WebGL2RenderingContext);
  vi.doMock("../features/gift-experience/engine/gift-experience-engine", () => ({
    createGiftExperienceEngine: () => ({
      play, dispose, stats: vi.fn(() => ({})), resize: vi.fn(), prewarm: vi.fn(), setFace: vi.fn(),
    }),
  }));
  try {
    render(
      <GiftOpeningExperience
        locale="zh"
        reward={{ headline: "500 Coins" }}
        onComplete={onComplete}
        onExit={vi.fn()}
      />,
    );
    const stage = screen.getByRole("group", { name: "Flink 礼品卡" });
    await waitFor(() => expect(stage).toHaveAttribute("data-engine-ready", "true"));
    // GL mode: no capsule button; keyboard on the stage opens the box.
    expect(screen.queryByRole("button", { name: "开启礼盒" })).toBeNull();
    fireEvent.keyDown(stage, { key: "Enter" });
    expect(play).toHaveBeenCalledTimes(1);
    const canvas = stage.querySelector(".portal-giftcard-unbox__canvas")!;
    fireEvent(canvas, new Event("webglcontextlost", { cancelable: true }));
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(stage).toHaveAttribute("data-phase", "opened");
    expect(stage).toHaveAttribute("data-fallback", "webp");
    expect(screen.getByText("500 Coins")).toBeInTheDocument();
    expect(screen.queryByText("继续领取")).toBeNull();
    expect(screen.queryByText("重新播放")).toBeNull();
    act(() => play.mock.calls[0][0]()); // late callback from the old engine
    expect(onComplete).toHaveBeenCalledTimes(1);
  } finally {
    vi.doUnmock("../features/gift-experience/engine/gift-experience-engine");
  }
});

test("claim-success/replay auto-play with no continue/back/replay buttons; exit via X", () => {
  vi.useFakeTimers();
  const onComplete = vi.fn();
  const { unmount } = render(
    <GiftOpeningExperience
      locale="en"
      theme="black-gold"
      reward={{ headline: "50GB/mo · 30 days", detail: "Premium plan" }}
      mode="claim-success"
      onComplete={onComplete}
      onExit={vi.fn()}
    />,
  );
  const stage = document.querySelector(".gift-experience");
  expect(stage).toHaveAttribute("data-nova-theme", "gold");
  expect(stage).toHaveAttribute("data-phase", "opening"); // auto-play
  expect(screen.queryByRole("button", { name: "Skip animation" })).toBeNull();
  act(() => vi.advanceTimersByTime(1600));
  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Replay" })).toBeNull();
  expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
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
  render(
    <GiftOpeningExperience locale="zh" reward={{ headline: "100 Coins" }} mode="preview" />,
  );
  const toggle = screen.getByRole("button", { name: "音效" });
  expect(toggle).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(toggle);
  // jsdom has no AudioContext: enable() returns false, stays muted,
  // and the opening is never blocked by sound.
  await vi.waitFor(() => expect(toggle).toHaveAttribute("aria-pressed", "false"));
  expect(document.querySelector(".gift-experience")).toHaveAttribute("data-sound", "off");
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  act(() => vi.advanceTimersByTime(1600));
  expect(document.querySelector(".gift-experience")).toHaveAttribute("data-phase", "opened");
});

test("lifecycle: StrictMode double-mount completes once; unmount restores scroll", () => {
  const onComplete = vi.fn();
  const { unmount } = render(
    <StrictMode>
      <GiftOpeningExperience
        locale="zh"
        reward={{ headline: "100 Coins" }}
        mode="preview"
        onComplete={onComplete}
      />
    </StrictMode>,
  );
  expect(document.querySelectorAll(".gift-experience")).toHaveLength(1);
  expect(document.body.style.overflow).toBe("hidden");
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  act(() => vi.advanceTimersByTime(1600));
  expect(onComplete).toHaveBeenCalledTimes(1);
  unmount();
  expect(document.body.style.overflow).toBe("");
  expect(document.querySelector(".gift-experience")).toBeNull();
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
    render(
      <GiftOpeningExperience
        locale="zh"
        theme="tech-future"
        reward={{ headline: "200 Coins" }}
        mode="preview"
        onComplete={onComplete}
      />,
    );
    expect(document.querySelector(".gift-experience"))
      .toHaveAttribute("data-fallback", "reduced");
    fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
    expect(document.querySelector(".gift-experience"))
      .toHaveAttribute("data-phase", "opened");
    expect(onComplete).toHaveBeenCalledTimes(1);
  } finally {
    window.matchMedia = original;
  }
});
