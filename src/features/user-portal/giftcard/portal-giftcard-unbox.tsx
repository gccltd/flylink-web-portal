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

// Unboxing stage for the claim flow. three.js is dynamic-imported in
// idle time (never in the first-screen bundle) and prewarmed —
// shaders compiled, card texture uploaded — before the user can
// click. Reduced-motion or WebGL-unavailable visitors get the
// existing CSS card version instead. Silent: no audio anywhere.
// Always skippable; onOpened fires exactly once.
export function PortalGiftcardUnbox({ locale, theme = null, face, onOpened }: Props) {
  const zh = locale === "zh";
  const snapshot = resolveGiftcardTheme(theme);
  const [phase, setPhase] = useState<Phase>("idle");
  const [engineReady, setEngineReady] = useState(false);
  const [fallback, setFallback] = useState<"css" | "reduced" | null>(null);
  const [cssKey, setCssKey] = useState(0);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GiftcardUnboxEngine | null>(null);
  const enginePromise = useRef<Promise<GiftcardUnboxEngine | null> | null>(null);
  const openedRef = useRef(false);
  const faceRef = useRef(face);
  faceRef.current = face;
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;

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
          if (cancelled || !canvasRef.current) return null;
          const engine = mod.createGiftcardUnboxEngine(
            canvasRef.current, snapshot.themeId, faceRef.current);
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
    // Theme is fixed for the life of one unboxing stage; a new batch
    // theme remounts via key from the parent when it matters.
  }, [snapshot.themeId]);

  // Face updates (preview arriving) redraw the texture before play.
  useEffect(() => {
    engineRef.current?.setFace(face);
  }, [face]);

  async function open() {
    if (phase !== "idle") return;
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

  if (fallback) {
    return (
      <div className="portal-giftcard-unbox" data-theme={snapshot.themeId} data-phase={phase}>
        <PortalGiftcardThemeCard
          locale={locale}
          theme={snapshot}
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
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      className="portal-giftcard-unbox portal-giftcard-unbox--gl"
      data-theme={snapshot.themeId}
      data-phase={phase}
      data-engine-ready={engineReady || undefined}
      role="img"
      aria-label={zh ? "Flink 礼品卡" : "Flink gift card"}
    >
      <canvas ref={canvasRef} className="portal-giftcard-unbox__canvas" aria-hidden="true" />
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
    </div>
  );
}
