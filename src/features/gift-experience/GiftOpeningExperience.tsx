import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { Gift, Maximize, Minimize, RotateCcw, Volume2, VolumeX, X } from "lucide-react";
import {
  resolveGiftExperience,
  type GiftExperienceMode,
} from "./gift-experience-config";
import type {
  PortalGiftcardPackagingId,
  PortalGiftcardThemeId,
  PortalGiftcardThemeSnapshot,
} from "../user-portal/giftcard/giftcard-theme";
import { PortalGiftcardThemeCard } from "../user-portal/giftcard/portal-giftcard-theme-card";
import type {
  GiftExperienceEngine,
  GiftExperienceFace,
} from "./engine/gift-experience-engine";
import type { GiftExperienceSound } from "./gift-experience-sound";

export type GiftOpeningReward = {
  /** Brand line on the card face. Defaults to "Flink · 礼品卡". Never a theme name. */
  brand?: string;
  /** Dynamic face value headline (real preview/redeem amount). */
  headline: string;
  detail?: string | null;
  badge?: string | null;
};

export type GiftOpeningExperienceProps = {
  locale: "zh" | "en";
  /** Backend batch snapshot (or bare theme id). Presentation only. */
  theme?: PortalGiftcardThemeId | PortalGiftcardThemeSnapshot | null;
  packaging?: PortalGiftcardPackagingId | null;
  /** Raw preview/redeem payload carrying the batch snapshot. */
  payload?: unknown;
  reward: GiftOpeningReward;
  /**
   * preview: manual open, then onComplete (claim landing / panel).
   * claim-success: auto-plays, continue exits via onExit.
   * replay: auto-plays, replay + exit controls shown.
   */
  mode?: GiftExperienceMode;
  autoPlay?: boolean;
  /** Fired once per play cycle when the card settles (or is skipped). */
  onComplete?: () => void;
  /** Continue/exit action. When set, a continue button shows once opened. */
  onExit?: () => void;
  continueLabel?: string;
  showExit?: boolean;
};

type Phase = "idle" | "opening" | "opened";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function webgl2Available(): boolean {
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
}

// Nova gift opening as a React component (P1). UI and engine are
// separate: this component owns chrome/controls/lifecycle, the
// three.js engine (bloom/starfield/celebration/drag view) and the
// WebAudio sound engine are dynamic-imported in idle time so neither
// enters the first-screen bundle, and both are prewarmed (shader
// compile + texture upload + hidden frame) before the user can
// click. Sound is default-muted and only created on explicit enable.
// Reduced-motion / no-WebGL visitors get the WebP packaging frames +
// dynamic CSS card. Unmount releases RAF, listeners, timers, sound
// and WebGL resources; StrictMode double-mount re-initializes on a
// fresh canvas.
export function GiftOpeningExperience({
  locale,
  theme = null,
  packaging = null,
  payload,
  reward,
  mode = "preview",
  autoPlay,
  onComplete,
  onExit,
  continueLabel,
  showExit,
}: GiftOpeningExperienceProps) {
  const zh = locale === "zh";
  const resolved = resolveGiftExperience({ theme, packaging, payload });
  // Theme locks once opening starts: a late preview response must not
  // swap packaging mid-flight. Before the click, a snapshot change
  // recreates the engine so packaging matches the batch.
  const [locked, setLocked] = useState<typeof resolved | null>(null);
  const active = locked ?? resolved;
  const { snapshot, config } = active;
  const face: GiftExperienceFace = {
    brand: reward.brand ?? (zh ? "Flink · 礼品卡" : "Flink · Gift Card"),
    headline: reward.headline,
    detail: reward.detail ?? null,
    badge: reward.badge ?? null,
  };

  const [phase, setPhase] = useState<Phase>("idle");
  const [engineReady, setEngineReady] = useState(false);
  const [fallback, setFallback] = useState<"webp" | "reduced" | null>(null);
  const [cssKey, setCssKey] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canvasGen, setCanvasGen] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GiftExperienceEngine | null>(null);
  const enginePromise = useRef<Promise<GiftExperienceEngine | null> | null>(null);
  const soundRef = useRef<GiftExperienceSound | null>(null);
  const completedRef = useRef(false);
  const phaseRef = useRef<Phase>("idle");
  phaseRef.current = phase;
  const faceRef = useRef(face);
  faceRef.current = face;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const dragRef = useRef<{ x: number; y: number; id: number; moved: boolean } | null>(null);
  const viewRef = useRef({ yaw: 0, pitch: 0, hoverX: 0, hoverY: 0 });
  const decayRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shouldAutoPlay = autoPlay ?? mode !== "preview";
  const exitVisible = showExit ?? mode === "replay";

  function later(fn: () => void, ms: number) {
    const timer = setTimeout(fn, ms);
    timersRef.current.push(timer);
    return timer;
  }

  function fireComplete() {
    if (completedRef.current) return;
    completedRef.current = true;
    setPhase("opened");
    const engine = engineRef.current;
    const stage = stageRef.current;
    if (engine && stage) {
      const stats = engine.stats();
      stage.dataset.unboxFrames = String(stats.frames);
      stage.dataset.unboxAvgMs = String(stats.avgMs);
      stage.dataset.unboxP95Ms = String(stats.p95Ms);
      stage.dataset.unboxMaxMs = String(stats.maxMs);
      stage.dataset.unboxDpr = String(stats.dpr);
      stage.dataset.unboxBloom = String(stats.bloom);
    }
    onCompleteRef.current?.();
  }

  // Idle prewarm: load three + compile + upload while the user reads.
  useEffect(() => {
    if (prefersReducedMotion()) {
      setFallback("reduced");
      return;
    }
    if (!webgl2Available()) {
      setFallback("webp");
      return;
    }
    let cancelled = false;
    const load = (): Promise<GiftExperienceEngine | null> => {
      enginePromise.current ??= import("./engine/gift-experience-engine")
        .then((mod) => {
          if (cancelled || !canvasRef.current) return null;
          const engine = mod.createGiftExperienceEngine(
            canvasRef.current, snapshot.themeId, faceRef.current);
          if (!engine) {
            if (!cancelled) setFallback("webp");
            return null;
          }
          engineRef.current = engine;
          const stage = stageRef.current;
          if (stage) engine.resize(stage.clientWidth, stage.clientHeight);
          engine.prewarm();
          if (!cancelled) setEngineReady(true);
          return engine;
        })
        .catch(() => {
          if (!cancelled) setFallback("webp");
          return null;
        });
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
      enginePromise.current = null;
      setEngineReady(false);
      setFallback("webp");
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
      const hadEngine = Boolean(engineRef.current);
      engineRef.current?.dispose();
      engineRef.current = null;
      enginePromise.current = null;
      setEngineReady(false);
      // The disposed canvas lost its WebGL context; a StrictMode
      // remount (or theme switch) must re-initialize on a fresh one.
      if (hadEngine) setCanvasGen((gen) => gen + 1);
    };
    // snapshot.themeId identifies the packaging; canvasGen forces a
    // fresh canvas after disposal.
  }, [snapshot.themeId, canvasGen]);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [face.brand, face.headline, face.detail, face.badge]);

  // Release timers / drag decay / sound on unmount.
  useEffect(() => () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    if (decayRef.current) clearInterval(decayRef.current);
    soundRef.current?.dispose();
    soundRef.current = null;
  }, []);

  useEffect(() => {
    const onFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => document.removeEventListener("fullscreenchange", onFullscreen);
  }, []);

  async function open() {
    if (phaseRef.current !== "idle") return;
    setLocked(active);
    completedRef.current = false;
    soundRef.current?.play(config.soundTheme);
    if (fallback === "reduced") {
      fireComplete();
      return;
    }
    if (fallback === "webp") {
      setPhase("opening");
      setCssKey((key) => key + 1);
      later(fireComplete, 1600);
      return;
    }
    setPhase("opening");
    const engine = engineRef.current ?? await enginePromise.current;
    if (completedRef.current) return; // skipped while the engine loaded
    if (!engine) {
      setFallback("webp");
      setCssKey((key) => key + 1);
      later(fireComplete, 1600);
      return;
    }
    engine.setFace(faceRef.current);
    engine.play(fireComplete);
  }

  // claim-success / replay auto-play once the engine (or fallback) is up.
  const autoPlayedRef = useRef(false);
  useEffect(() => {
    if (!shouldAutoPlay || autoPlayedRef.current || dismissed) return;
    if (!engineReady && !fallback) return;
    autoPlayedRef.current = true;
    void open();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldAutoPlay, engineReady, fallback, dismissed]);

  function skip() {
    if (phaseRef.current !== "opening") return;
    soundRef.current?.stop();
    if (engineRef.current && !fallback) {
      engineRef.current.skip(); // fires onComplete via play callback
      if (!completedRef.current) fireComplete();
    } else {
      fireComplete();
    }
  }

  function replay() {
    if (phaseRef.current === "opening") return;
    completedRef.current = false;
    setPhase("idle");
    phaseRef.current = "idle";
    soundRef.current?.play(config.soundTheme);
    if (fallback === "reduced") {
      fireComplete();
      return;
    }
    if (fallback === "webp" || !engineRef.current) {
      setPhase("opening");
      setCssKey((key) => key + 1);
      later(fireComplete, 1600);
      return;
    }
    setPhase("opening");
    engineRef.current.setFace(faceRef.current);
    engineRef.current.replay(fireComplete);
  }

  function dismiss() {
    soundRef.current?.stop();
    setDismissed(true);
    onExit?.();
  }

  async function toggleSound() {
    if (!soundRef.current) {
      const mod = await import("./gift-experience-sound").catch(() => null);
      if (!mod) return;
      soundRef.current = mod.createGiftExperienceSound();
    }
    const on = soundRef.current.enable(!soundOn);
    setSoundOn(on);
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen();
    } catch {
      // Fullscreen is best-effort chrome; never block the opening.
    }
  }

  // Drag to turn the idle box (Nova), hover tilts the settled card,
  // a clean click on the box opens it.
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    if (phaseRef.current !== "idle" || event.button !== 0) return;
    dragRef.current = { x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };
    if (decayRef.current) clearInterval(decayRef.current);
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const unit = Math.max(80, Math.min(rect.width, rect.height) * 0.18);
    const drag = dragRef.current;
    if (drag && drag.id === event.pointerId && phaseRef.current === "idle") {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 9) drag.moved = true;
      viewRef.current.yaw = Math.max(-0.59, Math.min(1.12, (dx / unit) * 0.78));
      viewRef.current.pitch = Math.max(-0.167, Math.min(0.32, (dy / unit) * 0.35));
      engineRef.current?.setView(viewRef.current);
      return;
    }
    if (phaseRef.current === "opened" && event.pointerType === "mouse") {
      viewRef.current.hoverX = Math.max(-1, Math.min(1, (event.clientX - rect.left - rect.width / 2) / (rect.width / 2)));
      viewRef.current.hoverY = Math.max(-1, Math.min(1, (rect.top + rect.height / 2 - event.clientY) / (rect.height / 2)));
      engineRef.current?.setView(viewRef.current);
    }
  }
  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moved && phaseRef.current === "idle"
      && !(event.target as HTMLElement).closest("button")) {
      void open();
      return;
    }
    // Ease the box back to rest (Nova decay).
    if (decayRef.current) clearInterval(decayRef.current);
    decayRef.current = setInterval(() => {
      viewRef.current.yaw *= 0.88;
      viewRef.current.pitch *= 0.88;
      engineRef.current?.setView(viewRef.current);
      if (Math.abs(viewRef.current.yaw) < 0.002 && Math.abs(viewRef.current.pitch) < 0.002
        && decayRef.current) {
        clearInterval(decayRef.current);
        decayRef.current = null;
      }
    }, 16);
  }

  if (dismissed) return null;

  const title = phase === "opened"
    ? (zh ? "你的礼物已开启" : "Your gift is open")
    : (zh ? config.titleZh : config.titleEn);
  const continueText = continueLabel
    ?? (mode === "claim-success"
      ? (zh ? "继续" : "Continue")
      : (zh ? "继续领取" : "Continue to claim"));

  const chrome = (
    <>
      <div className="gift-experience__header" aria-hidden="true">
        <span className="gift-experience__brand">
          <Gift />
          <strong>Flink</strong>
          <i />
          <span>{zh ? "礼品卡" : "Gift Card"}</span>
        </span>
      </div>
      <div className="gift-experience__copy" aria-live="polite">
        <span className="gift-experience__eyebrow">
          <i />{phase === "opened" ? "FLINK GIFT CARD" : "A GIFT FOR YOU"}<i />
        </span>
        <h2 className="gift-experience__title">{title}</h2>
      </div>
      <nav className="gift-experience__controls" aria-label={zh ? "播放设置" : "Playback settings"}>
        <button
          type="button"
          aria-label={zh ? "音效" : "Sound"}
          aria-pressed={soundOn}
          title={soundOn ? (zh ? "关闭音效" : "Mute") : (zh ? "开启音效" : "Enable sound")}
          onClick={() => void toggleSound()}
        >
          {soundOn ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
        </button>
        {typeof document !== "undefined" && document.fullscreenEnabled ? (
          <button
            type="button"
            aria-label={zh ? "全屏" : "Fullscreen"}
            aria-pressed={isFullscreen}
            title={zh ? "全屏" : "Fullscreen"}
            onClick={() => void toggleFullscreen()}
          >
            {isFullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
          </button>
        ) : null}
        {exitVisible && onExit ? (
          <button
            type="button"
            aria-label={zh ? "关闭" : "Close"}
            title={zh ? "关闭" : "Close"}
            onClick={dismiss}
          >
            <X aria-hidden="true" />
          </button>
        ) : null}
      </nav>
    </>
  );

  const dock = (
    <div className="gift-experience__dock">
      {phase === "idle" && !shouldAutoPlay ? (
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
      {phase === "opened" ? (
        <>
          <button
            type="button"
            className="gift-experience__replay"
            onClick={replay}
          >
            <RotateCcw aria-hidden="true" />
            {zh ? "重新播放" : "Replay"}
          </button>
          {onExit ? (
            <button type="button" className="portal-giftcard-unbox__action" onClick={dismiss}>
              <Gift aria-hidden="true" />
              {continueText}
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );

  const stageProps = {
    ref: stageRef,
    "data-theme": snapshot.themeId,
    "data-packaging": snapshot.packagingId,
    "data-theme-version": snapshot.themeVersion,
    "data-nova-theme": config.novaTheme,
    "data-mode": mode,
    "data-fullscreen": "true",
    "data-phase": phase,
    "data-sound": soundOn ? "on" : "off",
    style: config.cssVars as CSSProperties,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: () => { dragRef.current = null; },
    onPointerLeave: () => {
      viewRef.current.hoverX = 0;
      viewRef.current.hoverY = 0;
      engineRef.current?.setView(viewRef.current);
    },
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Escape" && phaseRef.current === "opening") skip();
    },
  };

  if (fallback) {
    return (
      <div
        {...stageProps}
        className="portal-giftcard-unbox gift-experience gift-experience--fallback"
        data-fallback={fallback}
      >
        {chrome}
        <div className="gift-experience__fallback-box" aria-hidden="true">
          <img
            className="gift-experience__fallback-base"
            src={config.fallbackWebp.base}
            alt=""
            draggable={false}
          />
          <img
            className="gift-experience__fallback-lid"
            src={config.fallbackWebp.lid}
            alt=""
            draggable={false}
          />
        </div>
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
        {dock}
      </div>
    );
  }

  return (
    <div
      {...stageProps}
      className="portal-giftcard-unbox portal-giftcard-unbox--gl gift-experience"
      data-engine-ready={engineReady || undefined}
      role="img"
      aria-label={zh ? "Flink 礼品卡" : "Flink gift card"}
    >
      <canvas
        key={`${snapshot.themeId}-${canvasGen}`}
        ref={canvasRef}
        className="portal-giftcard-unbox__canvas"
        aria-hidden="true"
      />
      <span className="portal-giftcard-unbox__sr-face">
        {face.brand} · {face.headline}
        {face.detail ? ` · ${face.detail}` : ""}
      </span>
      {!engineReady && phase === "idle" ? (
        <span className="portal-giftcard-unbox__placeholder" aria-hidden="true">
          <Gift />
        </span>
      ) : null}
      {chrome}
      {dock}
    </div>
  );
}
