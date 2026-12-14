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

test("previewFace returns face + snapshot; failures never fabricate a face", async () => {
  const ok = createPortalGiftcardClient({
    fetchFn: vi.fn(async () => jsonResponse(200, {
      preview: {
        kind: "coins", audience: "all", title: "黑金礼包",
        claimEndAt: "2027-01-01T00:00:00.000Z", amountUnits: 500, expiryDays: 30,
        snapshot: { themeId: "black-gold", themeVersion: "v1", packagingId: "blackgold-box" },
      },
    })) as never,
  });
  await expect(ok.previewFace!(CODE)).resolves.toMatchObject({
    kind: "coins", amountUnits: 500,
    theme: { themeId: "black-gold", packagingId: "blackgold-box", isFallback: false },
  });
  for (const status of [400, 503]) {
    const gated = createPortalGiftcardClient({
      fetchFn: vi.fn(async () => jsonResponse(status, { error: { code: "giftcard_code_invalid" } })) as never,
    });
    await expect(gated.previewFace!(CODE)).rejects.toBeTruthy();
  }
  const broken = createPortalGiftcardClient({
    fetchFn: vi.fn(async () => { throw new Error("network"); }) as never,
  });
  await expect(broken.previewFace!(CODE)).rejects.toBeTruthy();
  await expect(broken.previewFace!("short")).rejects.toMatchObject({ code: "invalid_code" });
});

test("panel: preview themes confirm, credited result celebrates with Nova then dismisses", async () => {
  const previewFace = vi.fn(async () => ({
    kind: "coins" as const, audience: "all", title: "黑金礼包",
    claimEndAt: "2027-01-01T00:00:00.000Z", amountUnits: 500, expiryDays: 30,
    plan: null, monthlyTrafficGb: null, durationDays: null,
    theme: { themeId: "black-gold" as const, themeVersion: "v1",
      packagingId: "blackgold-box" as const, isFallback: false },
  }));
  const redeem = vi.fn(async () => ({
    redemptionRef: "gcr_theme3", status: "credited", kind: "coins" as const,
    title: "黑金礼包", creditedAt: "2026-12-13T00:00:00.000Z", replayed: false,
    amountUnits: 500,
    coinsUsage: { issuedUnits: 500, availableUnits: 500, expiresAt: "2026-12-20T00:00:00.000Z" },
    subscriptionUsage: null,
    theme: { themeId: "black-gold" as const, themeVersion: "v1",
      packagingId: "blackgold-box" as const, isFallback: false },
  }));
  const { container } = render(
    <PortalGiftcardPanel locale="zh" giftcardClient={{ redeem, previewFace }}
      sessionRef={SESSION} initialCode={CODE} />,
  );
  openGiftBox();
  expect(redeem).not.toHaveBeenCalled();
  expect(previewFace).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(
    container.querySelector(".portal-giftcard-theme-card"))
    .toHaveAttribute("data-theme", "black-gold"));
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect((await screen.findAllByText(/500 Coins 已到账/)).length).toBeGreaterThan(0);
  // Fresh credit: Nova claim-success stage, not the plain CSS card.
  const stage = container.querySelector(".gift-experience");
  expect(stage).toHaveAttribute("data-nova-theme", "gold");
  const skip = screen.queryByRole("button", { name: "跳过动画" });
  if (skip) fireEvent.click(skip);
  fireEvent.click(await screen.findByRole("button", { name: "继续" }, { timeout: 5000 }));
  expect(container.querySelector(".gift-experience")).toBeNull();
  expect(screen.getAllByText(/500 Coins 已到账/).length).toBeGreaterThan(0);
  expect(redeem).toHaveBeenCalledTimes(1);
});

test("panel: alreadyOpened skips unbox straight to confirm (no repeat opening)", () => {
  const redeem = vi.fn(async () => { throw new Error("unused"); });
  render(
    <PortalGiftcardPanel locale="zh" giftcardClient={{ redeem }}
      sessionRef={SESSION} initialCode={CODE} alreadyOpened />,
  );
  expect(screen.queryByRole("button", { name: "开启礼盒" })).toBeNull();
  expect(screen.getByRole("button", { name: "确认兑换" })).toBeInTheDocument();
  expect(redeem).not.toHaveBeenCalled();
});

test("panel: preview failure keeps default theme and redemption still works", async () => {
  const previewFace = vi.fn(async () => { throw new Error("no preview"); });
  const redeem = vi.fn(async () => ({
    redemptionRef: "gcr_theme4", status: "pending", kind: null,
    title: null, creditedAt: null, replayed: false, amountUnits: null,
    coinsUsage: null, subscriptionUsage: null,
    theme: { themeId: "tech-future" as const, themeVersion: "v1",
      packagingId: "tech-hologram" as const, isFallback: true },
  }));
  const { container } = render(
    <PortalGiftcardPanel locale="zh" giftcardClient={{ redeem, previewFace }}
      sessionRef={SESSION} initialCode={CODE} />,
  );
  openGiftBox();
  fireEvent.click(screen.getByRole("button", { name: "确认兑换" }));
  expect((await screen.findAllByText("已受理，正在发放")).length).toBeGreaterThan(0);
  expect(container.querySelector(".portal-giftcard-theme-card"))
    .toHaveAttribute("data-theme", "tech-future");
  // Pending is not a credit: no celebration stage.
  expect(container.querySelector(".gift-experience")).toBeNull();
});

test("claim landing: unbox stage themes from snapshot prop; alreadyOpened keeps summary card", () => {
  const { container, rerender } = render(
    <PortalGiftcardClaimLanding locale="zh" capturedCode={CODE}
      registerHref="/register#portal=redeem" onCodeCaptured={vi.fn()} onSignIn={vi.fn()} />,
  );
  expect(container.querySelector(".gift-experience"))
    .toHaveAttribute("data-theme", "tech-future");
  rerender(
    <PortalGiftcardClaimLanding locale="zh" capturedCode={CODE}
      registerHref="/register#portal=redeem" onCodeCaptured={vi.fn()} onSignIn={vi.fn()}
      theme={{ themeId: "cute-flink", themeVersion: "v1",
        packagingId: "cute-robot", isFallback: false }} />,
  );
  expect(container.querySelector(".gift-experience"))
    .toHaveAttribute("data-theme", "cute-flink");
  // Returning after opening: no second unbox, card summary retained.
  rerender(
    <PortalGiftcardClaimLanding key="opened" locale="zh" capturedCode={CODE}
      registerHref="/register#portal=redeem" onCodeCaptured={vi.fn()} onSignIn={vi.fn()}
      alreadyOpened />,
  );
  expect(container.querySelector(".gift-experience")).toBeNull();
  expect(screen.getByText(/礼品卡码已保留/)).toBeInTheDocument();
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

test("unbox stage: opened actions live inside stage; sign-in removes stage first", () => {
  const onSignIn = vi.fn();
  const { container } = render(
    <PortalGiftcardClaimLanding locale="zh" capturedCode={CODE}
      registerHref={`/register#portal=redeem&code=${CODE}`}
      onCodeCaptured={vi.fn()} onSignIn={onSignIn}
      theme={{ themeId: "cute-flink", themeVersion: "v1", packagingId: "cute-robot", isFallback: false }} />,
  );
  const stage = container.querySelector(".gift-experience");
  expect(stage).toHaveAttribute("data-theme", "cute-flink");
  expect(stage).toHaveAttribute("data-packaging", "cute-robot");
  openGiftBox();
  const signIn = screen.getByRole("button", { name: "登录领取" });
  expect(stage?.contains(signIn)).toBe(true);
  fireEvent.click(signIn);
  // Stage (and its scroll lock / fullscreen layer) is gone before the
  // login form is focused, so nothing occludes it.
  expect(container.querySelector(".gift-experience")).toBeNull();
  expect(onSignIn).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/礼品卡码已保留/)).toBeInTheDocument();
});

test("nova celebration: source pieces draw, then fade out before card settle", async () => {
  const { celebration } = await import(
    "../features/gift-experience/engine/nova-celebration");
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
