import { useEffect, useRef, useState } from "react";
import { Gift } from "lucide-react";
import {
  resolveGiftcardTheme,
  type PortalGiftcardThemeSnapshot,
} from "./giftcard-theme";
import { PortalGiftcardThemeCard } from "./portal-giftcard-theme-card";
import type {
  GiftcardUnboxEngine,
  GiftcardUnboxFace,
} from "./unbox/giftcard-unbox-engine";

type Props = {
  locale: "zh" | "en";
  theme?: PortalGiftcardThemeSnapshot | null;
  /** Dynamic card face (real preview face value; never baked art). */
  face: GiftcardUnboxFace;
  /** Fired once when the unboxing settles (or is skipped). */
  onOpened: () => void;
  /** Continue button on the settled fullscreen card (landing reopens
   *  the sign-in dialog). The stage hides itself either way. */
  onDismiss?: () => void;
};

type Phase = "idle" | "opening" | "opened";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function webgl2Available(): boolean {
  try {
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext("webgl2"));
  } catch {
    return false;
  }
}

// Fullscreen unboxing stage for the claim flow (fixed to the
// viewport like the Nova source, per-theme packaging in the engine).
// Faithful Nova layers: painted sky, animated field, WebGL box
// through fullscreen bloom, front lights/celebration on top.
// three.js is dynamic-imported in
// idle time (never in the first-screen bundle) and prewarmed —
// shaders compiled, card texture uploaded — before the user can
// click. Reduced-motion or WebGL-unavailable visitors get the
// existing CSS card version instead. Silent: no audio anywhere.
// Always skippable; onOpened fires exactly once.
export function PortalGiftcardUnbox({ locale, theme = null, face, onOpened, onDismiss }: Props) {
  const zh = locale === "zh";
  const snapshot = resolveGiftcardTheme(theme);
  // Theme locks once opening starts: a late preview response must
  // not swap packaging mid-flight (or remount the GL canvas). Before
  // the click, a preview theme change recreates the engine on a
  // fresh canvas (keyed below) so packaging matches the batch.
  const [lockedTheme, setLockedTheme] = useState<typeof snapshot | null>(null);
  const active = lockedTheme ?? snapshot;
  const [phase, setPhase] = useState<Phase>("idle");
  const [engineReady, setEngineReady] = useState(false);
  const [skyReady, setSkyReady] = useState(false);
  const [fallback, setFallback] = useState<"css" | "reduced" | null>(null);
  const [cssKey, setCssKey] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const skyRef = useRef<HTMLCanvasElement | null>(null);
  const fieldRef = useRef<HTMLCanvasElement | null>(null);
  const lightsRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GiftcardUnboxEngine | null>(null);
  const enginePromise = useRef<Promise<GiftcardUnboxEngine | null> | null>(null);
  const openedRef = useRef(false);
  const faceRef = useRef(face);
  faceRef.current = face;
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;
  const openRef = useRef<() => Promise<void>>(async () => {});
  openRef.current = () => open();

  function fireOpened() {
    if (openedRef.current) return;
    openedRef.current = true;
    setPhase("opened");
    const engine = engineRef.current;
    if (engine && stageRef.current) {
      const stats = engine.stats();
      stageRef.current.dataset.unboxFrames = String(stats.frames);
      stageRef.current.dataset.unboxAvgMs = String(stats.avgMs);
      stageRef.current.dataset.unboxP95Ms = String(stats.p95Ms);
      stageRef.current.dataset.unboxMaxMs = String(stats.maxMs);
      stageRef.current.dataset.unboxDpr = String(stats.dpr);
    }
    onOpenedRef.current();
  }

  // Idle prewarm: load three + compile + upload while the user reads.
  useEffect(() => {
    setSkyReady(false);
    if (prefersReducedMotion()) {
      setFallback("reduced");
      return;
    }
    if (!webgl2Available()) {
      setFallback("css");
      return;
    }
    let cancelled = false;
    const load = (): Promise<GiftcardUnboxEngine | null> => {
      enginePromise.current ??= import("./unbox/giftcard-unbox-engine")
        .then((mod) => {
          if (cancelled || !canvasRef.current || !skyRef.current
            || !fieldRef.current || !lightsRef.current) return null;
          const engine = mod.createGiftcardUnboxEngine(
            canvasRef.current, active.themeId, faceRef.current,
            { sky: skyRef.current, field: fieldRef.current, lights: lightsRef.current },
            {
              onSkyReady: () => { if (!cancelled) setSkyReady(true); },
              onRequestOpen: () => { void openRef.current(); },
            });
          if (!engine) return null;
          engineRef.current = engine;
          const stage = stageRef.current;
          if (stage) engine.resize(stage.clientWidth, stage.clientHeight);
          engine.prewarm();
          if (!cancelled) setEngineReady(true);
          return engine;
        })
        .catch(() => null);
      return enginePromise.current;
    };
    const idle = typeof window.requestIdleCallback === "function"
      ? window.requestIdleCallback(() => { void load(); }, { timeout: 1500 })
      : window.setTimeout(() => { void load(); }, 350);
    const canvas = canvasRef.current;
    const onContextLost = (event: Event) => {
      event.preventDefault();
      engineRef.current?.dispose();
      engineRef.current = null;
      setFallback("css");
    };
    canvas?.addEventListener("webglcontextlost", onContextLost);
    const stage = stageRef.current;
    const observer = typeof ResizeObserver === "function" && stage
      ? new ResizeObserver(() => {
        engineRef.current?.resize(stage.clientWidth, stage.clientHeight);
      })
      : null;
    if (stage && observer) observer.observe(stage);
    return () => {
      cancelled = true;
      if (typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idle as number);
      } else {
        window.clearTimeout(idle as number);
      }
      observer?.disconnect();
      canvas?.removeEventListener("webglcontextlost", onContextLost);
      engineRef.current?.dispose();
      engineRef.current = null;
      enginePromise.current = null;
    };
  }, [active.themeId]);

  // Fullscreen stage: lock page scroll while it covers the viewport.
  useEffect(() => {
    if (dismissed) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [dismissed]);

  // Face updates (preview arriving) redraw the texture before play.
  useEffect(() => {
    engineRef.current?.setFace(face);
  }, [face]);

  async function open() {
    if (phase !== "idle") return;
    setLockedTheme(active);
    if (fallback === "reduced") {
      fireOpened();
      return;
    }
    if (fallback === "css") {
      setPhase("opening");
      setCssKey((key) => key + 1);
      window.setTimeout(fireOpened, 1600);
      return;
    }
    setPhase("opening");
    const engine = engineRef.current ?? await enginePromise.current;
    if (openedRef.current) return; // skipped while the engine loaded
    if (!engine) {
      // Engine failed to load/create: CSS version takes over.
      setFallback("css");
      setCssKey((key) => key + 1);
      window.setTimeout(fireOpened, 1600);
      return;
    }
    engine.setFace(faceRef.current);
    engine.play(fireOpened);
  }

  function skip() {
    if (phase !== "opening") return;
    if (engineRef.current && !fallback) {
      engineRef.current.skip(); // fires onOpened via play callback
      if (!openedRef.current) fireOpened();
    } else {
      fireOpened();
    }
  }

  function dismiss() {
    setDismissed(true);
    onDismiss?.();
  }

  if (dismissed) return null;

  const continueButton = phase === "opened" ? (
    <button type="button" className="portal-giftcard-unbox__action" onClick={dismiss}>
      <Gift aria-hidden="true" />
      {zh ? "继续领取" : "Continue to claim"}
    </button>
  ) : null;

  if (fallback) {
    return (
      <div
        className="portal-giftcard-unbox"
        data-theme={active.themeId}
        data-packaging={active.packagingId}
        data-fullscreen="true"
        data-phase={phase}
      >
        <PortalGiftcardThemeCard
          locale={locale}
          theme={active}
          headline={face.headline}
          detail={face.detail}
          badge={face.badge}
          unboxing={phase !== "idle"}
          unboxingKey={cssKey}
          hideSkip
        />
        {phase === "idle" ? (
          <button
            type="button"
            className="portal-giftcard-unbox__action"
            onClick={() => void open()}
          >
            <Gift aria-hidden="true" />
            {zh ? "开启礼盒" : "Open the gift box"}
          </button>
        ) : null}
        {phase === "opening" ? (
          <button type="button" className="portal-giftcard-unbox__skip" onClick={skip}>
            {zh ? "跳过动画" : "Skip animation"}
          </button>
        ) : null}
        {continueButton}
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      className="portal-giftcard-unbox portal-giftcard-unbox--gl"
      data-theme={active.themeId}
      data-packaging={active.packagingId}
      data-fullscreen="true"
      data-phase={phase}
      data-engine-ready={engineReady || undefined}
      data-sky-ready={skyReady || undefined}
      data-nova-layers="sky,field,gl,lights"
      data-bloom="true"
      role="img"
      aria-label={zh ? "Flink 礼品卡" : "Flink gift card"}
    >
      <canvas key={`sky-${active.themeId}`} ref={skyRef} className="portal-giftcard-unbox__layer portal-giftcard-unbox__sky" aria-hidden="true" />
      <canvas key={`field-${active.themeId}`} ref={fieldRef} className="portal-giftcard-unbox__layer" aria-hidden="true" />
      <canvas key={active.themeId} ref={canvasRef} className="portal-giftcard-unbox__canvas" aria-hidden="true" />
      <canvas key={`lights-${active.themeId}`} ref={lightsRef} className="portal-giftcard-unbox__layer portal-giftcard-unbox__lights" aria-hidden="true" />
      <span className="portal-giftcard-unbox__sr-face">
        {face.brand} · {face.headline}
        {face.detail ? ` · ${face.detail}` : ""}
      </span>
      {!engineReady && phase === "idle" ? (
        <span className="portal-giftcard-unbox__placeholder" aria-hidden="true">
          <Gift />
        </span>
      ) : null}
      {phase === "idle" ? (
        <button
          type="button"
          className="portal-giftcard-unbox__action"
          onClick={() => void open()}
        >
          <Gift aria-hidden="true" />
          {zh ? "开启礼盒" : "Open the gift box"}
        </button>
      ) : null}
      {phase === "opening" ? (
        <button type="button" className="portal-giftcard-unbox__skip" onClick={skip}>
          {zh ? "跳过动画" : "Skip animation"}
        </button>
      ) : null}
      {continueButton}
    </div>
  );
}
