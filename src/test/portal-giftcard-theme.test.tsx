import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";

// Captured-code flow: unboxing first (CSS fallback under jsdom).
function openGiftBox() {
  fireEvent.click(screen.getByRole("button", { name: "开启礼盒" }));
  fireEvent.click(screen.getByRole("button", { name: "跳过动画" }));
}
import { resolveGiftcardTheme } from "../features/user-portal/giftcard/giftcard-theme";
import { createPortalGiftcardClient } from "../features/user-portal/giftcard/giftcard-client";
import { PortalGiftcardPanel } from "../features/user-portal/giftcard/portal-giftcard-panel";
import { PortalGiftcardClaimLanding } from "../features/user-portal/giftcard/portal-giftcard-claim-landing";
import { PortalGiftcardThemeCard } from "../features/user-portal/giftcard/portal-giftcard-theme-card";

const CODE = "A".repeat(32);
const SESSION = "cognito_read_only";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

test("resolver: three themes, nested snapshot, packaging-only, version forms", () => {
  expect(resolveGiftcardTheme({ themeId: "tech-future", themeVersion: "v1", packagingId: "tech-hologram" }))
    .toEqual({ themeId: "tech-future", themeVersion: "v1", packagingId: "tech-hologram", isFallback: false });
  expect(resolveGiftcardTheme({ redemption: { snapshot: { themeId: "cute-flink", themeVersion: 1, packagingId: "cute-robot" } } }))
    .toEqual({ themeId: "cute-flink", themeVersion: "v1", packagingId: "cute-robot", isFallback: false });
  expect(resolveGiftcardTheme({ preview: { packagingId: "blackgold-box" } }).themeId).toBe("black-gold");
  expect(resolveGiftcardTheme("black-gold").packagingId).toBe("blackgold-box");
  // Mismatched packaging is replaced by the theme's own packaging.
  expect(resolveGiftcardTheme({ themeId: "cute-flink", packagingId: "blackgold-box" }).packagingId)
    .toBe("cute-robot");
});

test("resolver: missing/unknown/malformed input falls back to tech-future, never throws", () => {
  for (const input of [null, undefined, {}, { themeId: "neon-2099" }, { snapshot: "junk" }, 42, []]) {
    expect(resolveGiftcardTheme(input)).toEqual({
      themeId: "tech-future", themeVersion: "v1",
      packagingId: "tech-hologram", isFallback: true,
    });
  }
});

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json" },
  });
}

test("redeem response theme snapshot is parsed; absent snapshot defaults", async () => {
  const themed = createPortalGiftcardClient({
    fetchFn: vi.fn(async () => jsonResponse(200, {
      redemption: {
        redemptionRef: "gcr_theme1", status: "credited", kind: "coins",
        title: "萌系礼包", creditedAt: "2026-12-13T00:00:00.000Z",
        replayed: false, amountUnits: 100,
        usage: { issuedUnits: 100, availableUnits: 100, expiresAt: "2026-12-20T00:00:00.000Z" },
        themeId: "cute-flink", themeVersion: "v1", packagingId: "cute-robot",
      },
    })) as never,
  });
  const result = await themed.redeem({ sessionRef: SESSION, code: CODE });
  expect(result.theme).toEqual({
    themeId: "cute-flink", themeVersion: "v1", packagingId: "cute-robot", isFallback: false,
  });

  const plain = createPortalGiftcardClient({
    fetchFn: vi.fn(async () => jsonResponse(202, {
      redemption: {
        redemptionRef: "gcr_theme2", status: "pending", kind: null,
        title: null, creditedAt: null, replayed: false,
      },
    })) as never,
  });
  const pending = await plain.redeem({ sessionRef: SESSION, code: CODE });
  expect(pending.theme.themeId).toBe("tech-future");
  expect(pending.theme.isFallback).toBe(true);
});

test("preview returns the snapshot on 200 and null (never throws) on any failure", async () => {
  const ok = createPortalGiftcardClient({
    fetchFn: vi.fn(async () => jsonResponse(200, {
      preview: { snapshot: { themeId: "black-gold", themeVersion: "v1", packagingId: "blackgold-box" } },
    })) as never,
  });
  await expect(ok.preview!({ sessionRef: SESSION, code: CODE })).resolves.toMatchObject({
    themeId: "black-gold", packagingId: "blackgold-box", isFallback: false,
  });

  for (const status of [400, 404, 503]) {
    const gated = createPortalGiftcardClient({
      fetchFn: vi.fn(async () => jsonResponse(status, { error: { code: "x" } })) as never,
    });
    await expect(gated.preview!({ sessionRef: SESSION, code: CODE })).resolves.toBeNull();
  }
  const broken = createPortalGiftcardClient({
    fetchFn: vi.fn(async () => { throw new Error("network"); }) as never,
  });
  await expect(broken.preview!({ sessionRef: SESSION, code: CODE })).resolves.toBeNull();
  await expect(broken.preview!({ sessionRef: SESSION, code: "short" })).resolves.toBeNull();
});

test("panel: preview themes the confirm step, redeem result unboxes and can skip", async () => {
  const preview = vi.fn(async () => ({
    themeId: "black-gold" as const, themeVersion: "v1",
    packagingId: "blackgold-box" as const, isFallback: false,
  }));
  const redeem = vi.fn(async () => ({
    redemptionRef: "gcr_theme3", status: "credited", kind: "coins" as const,
    title: "黑金礼包", creditedAt: "2026-12-13T00:00:00.000Z", replayed: false,
    amountUnits: 500,
    coinsUsage: { issuedUnits: 500, availableUnits: 500, expiresAt: "2026-12-20T00:00:00.000Z" },
    subscriptionUsage: null,
    theme: {
      themeId: "black-gold" as const, themeVersion: "v1",
      packagingId: "blackgold-box" as const, isFallback: false,
    },
  }));
  const { container } = render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem, preview }}
      sessionRef={SESSION}
      initialCode={CODE}
    />,
  );
  const card = () => container.querySelector(".portal-giftcard-theme-card");
  expect(card()).toHaveAttribute("data-theme", "tech-future");

  openGiftBox();
  expect(redeem).not.toHaveBeenCalled();
  expect(preview).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(card()).toHaveAttribute("data-theme", "black-gold"));
  expect(card()).toHaveAttribute("data-packaging", "blackgold-box");

  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect(await screen.findByText(/500 Coins 已到账/)).toBeInTheDocument();
  await vi.waitFor(() => expect(card()).toHaveAttribute("data-phase", "opening"));
  fireEvent.click(screen.getByRole("button", { name: "跳过动画" }));
  expect(card()).toHaveAttribute("data-phase", "opened");
  expect(screen.queryByRole("button", { name: "跳过动画" })).not.toBeInTheDocument();
});

test("panel: preview failure keeps default theme and redemption still works", async () => {
  const preview = vi.fn(async () => null);
  const redeem = vi.fn(async () => ({
    redemptionRef: "gcr_theme4", status: "pending", kind: null,
    title: null, creditedAt: null, replayed: false, amountUnits: null,
    coinsUsage: null, subscriptionUsage: null,
    theme: {
      themeId: "tech-future" as const, themeVersion: "v1",
      packagingId: "tech-hologram" as const, isFallback: true,
    },
  }));
  const { container } = render(
    <PortalGiftcardPanel
      locale="zh"
      giftcardClient={{ redeem, preview }}
      sessionRef={SESSION}
      initialCode={CODE}
    />,
  );
  openGiftBox();
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect(await screen.findByText("已受理，正在发放")).toBeInTheDocument();
  expect(container.querySelector(".portal-giftcard-theme-card"))
    .toHaveAttribute("data-theme", "tech-future");
});

test("claim landing: default tech-future face, snapshot prop switches theme", () => {
  const { container, rerender } = render(
    <PortalGiftcardClaimLanding
      locale="zh"
      capturedCode={CODE}
      registerHref="/register#portal=redeem"
      onCodeCaptured={vi.fn()}
      onSignIn={vi.fn()}
    />,
  );
  expect(container.querySelector(".portal-giftcard-theme-card"))
    .toHaveAttribute("data-theme", "tech-future");
  rerender(
    <PortalGiftcardClaimLanding
      locale="zh"
      capturedCode={CODE}
      registerHref="/register#portal=redeem"
      onCodeCaptured={vi.fn()}
      onSignIn={vi.fn()}
      theme={{
        themeId: "cute-flink", themeVersion: "v1",
        packagingId: "cute-robot", isFallback: false,
      }}
    />,
  );
  expect(container.querySelector(".portal-giftcard-theme-card"))
    .toHaveAttribute("data-theme", "cute-flink");
});

test("card face: no theme name in visible text or aria-label, any theme/locale", () => {
  const themeNames = [
    "科技未来", "萌系 Flink", "黑金臻选",
    "Tech Future", "Cute Flink", "Black & Gold",
  ];
  const themes = [
    { themeId: "tech-future", packagingId: "tech-hologram" },
    { themeId: "cute-flink", packagingId: "cute-robot" },
    { themeId: "black-gold", packagingId: "blackgold-box" },
  ] as const;
  for (const locale of ["zh", "en"] as const) {
    for (const theme of themes) {
      const { container, unmount } = render(
        <PortalGiftcardThemeCard
          locale={locale}
          theme={{ ...theme, themeVersion: "v1", isFallback: false }}
          headline="100 Coins"
        />,
      );
      const card = container.querySelector(".portal-giftcard-theme-card");
      expect(card).toHaveAttribute(
        "aria-label",
        locale === "zh" ? "Flink 礼品卡" : "Flink gift card",
      );
      const face = `${card?.getAttribute("aria-label") ?? ""} ${card?.textContent ?? ""}`;
      for (const name of themeNames) {
        expect(face).not.toContain(name);
      }
      unmount();
    }
  }
});

test("unbox stage is fullscreen with per-theme packaging; continue dismisses", () => {
  const onDismiss = vi.fn();
  const { container } = render(
    <PortalGiftcardClaimLanding
      locale="zh"
      capturedCode={CODE}
      registerHref={`/register#portal=redeem&code=${CODE}`}
      onCodeCaptured={vi.fn()}
      onSignIn={vi.fn()}
      theme={{ themeId: "cute-flink", themeVersion: "v1", packagingId: "cute-robot", isFallback: false }}
    />,
  );
  const stage = container.querySelector(".portal-giftcard-unbox");
  expect(stage).toHaveAttribute("data-fullscreen", "true");
  expect(stage).toHaveAttribute("data-theme", "cute-flink");
  expect(stage).toHaveAttribute("data-packaging", "cute-robot");
  openGiftBox();
  // Settled fullscreen card offers continue; dialog is already up, so
  // close it first, then continue reopens it and hides the stage.
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  fireEvent.click(screen.getByRole("button", { name: "继续领取" }));
  expect(container.querySelector(".portal-giftcard-unbox")).toBeNull();
  expect(screen.getByRole("dialog", { name: "登录或注册领取礼品卡" })).toBeInTheDocument();
  expect(onDismiss).not.toHaveBeenCalled(); // landing wires its own handler
});

test("nova celebration: source pieces draw, then fade out before card settle", async () => {
  const { celebration } = await import(
    "../features/user-portal/giftcard/unbox/nova-celebration");
  const env = {
    w: 1440, h: 900, dpr: 1, cx: 720, cy: 423, unit: 158,
    wide: false, cardW: 635, cardH: 376,
  };
  const makeCtx = () => {
    const gradient = { addColorStop: vi.fn() };
    return {
      save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
      scale: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      closePath: vi.fn(), fill: vi.fn(), arc: vi.fn(), clip: vi.fn(),
      bezierCurveTo: vi.fn(), quadraticCurveTo: vi.fn(), stroke: vi.fn(),
      fillRect: vi.fn(),
      createLinearGradient: vi.fn(() => gradient),
      createRadialGradient: vi.fn(() => gradient),
      globalAlpha: 1, globalCompositeOperation: "source-over",
      fillStyle: "", strokeStyle: "", lineWidth: 1, filter: "",
    };
  };
  for (const mode of [0, 1, 2]) {
    const during = makeCtx();
    celebration(during as never, env, mode, 1.2, true);
    expect(during.save).toHaveBeenCalled();
    expect(during.fill).toHaveBeenCalled();
    // After 2.35s fireworks are fully faded: nothing draws over
    // the settled card face.
    const settled = makeCtx();
    celebration(settled as never, env, mode, 2.6, true);
    expect(settled.save).not.toHaveBeenCalled();
    expect(settled.fill).not.toHaveBeenCalled();
  }
});
