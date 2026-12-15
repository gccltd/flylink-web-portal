import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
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
  /** Render claim actions inside the fullscreen stage instead of Continue. */
  openedActions?: ReactNode;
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
  openedActions,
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
  const [skyReady, setSkyReady] = useState(false);
  const [fallback, setFallback] = useState<"webp" | "reduced" | null>(null);
  const [cssKey, setCssKey] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canvasGen, setCanvasGen] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const skyRef = useRef<HTMLCanvasElement | null>(null);
  const fieldRef = useRef<HTMLCanvasElement | null>(null);
  const lightsRef = useRef<HTMLCanvasElement | null>(null);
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
  const tapRef = useRef<{ x: number; y: number } | null>(null);
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openRef = useRef<() => Promise<void>>(async () => {});
  const shouldAutoPlay = autoPlay ?? mode !== "preview";
  const exitVisible = showExit ?? mode === "replay";

  function fireComplete() {
    if (!stageRef.current || completedRef.current) return;
    completedRef.current = true;
    // Skipping a fallback cycle must not cut the next replay short.
    if (finishTimer.current !== null) clearTimeout(finishTimer.current);
    finishTimer.current = null;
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
    if (dismissed || fallback) return;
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
          if (cancelled || !canvasRef.current || !skyRef.current
            || !fieldRef.current || !lightsRef.current) return null;
          const engine = mod.createGiftExperienceEngine(
            canvasRef.current, snapshot.themeId, faceRef.current,
            { sky: skyRef.current, field: fieldRef.current, lights: lightsRef.current },
            {
              onSkyReady: () => { if (!cancelled) setSkyReady(true); },
              // Tap on the box opens it (drag turns it; engine-owned).
              onRequestOpen: () => { void openRef.current(); },
            });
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
      // The GL callback can no longer finish this play. Reveal the
      // static card now; an idle box still waits for the user to open it.
      setFallback("webp");
      if (phaseRef.current === "opening") {
        soundRef.current?.stop();
        fireComplete();
      }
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
  }, [snapshot.themeId, canvasGen, dismissed, fallback]);

  // Release the scroll lock before the next screen focuses its form.
  useLayoutEffect(() => {
    if (dismissed) return;
    const stage = stageRef.current;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      if (stage && document.fullscreenElement === stage) {
        // The browser can also exit automatically when it removes the stage.
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, [dismissed]);

  // Face updates (preview arriving) redraw the texture before play.
  useEffect(() => {
    engineRef.current?.setFace(face);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [face.brand, face.headline, face.detail, face.badge]);

  useEffect(() => {
    if (dismissed) return;
    const onFullscreen = () => setIsFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      if (finishTimer.current !== null) clearTimeout(finishTimer.current);
      finishTimer.current = null;
      soundRef.current?.dispose();
      soundRef.current = null;
    };
  }, [dismissed]);

  async function open() {
    if (phaseRef.current !== "idle") return;
    phaseRef.current = "opening";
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
      finishTimer.current = setTimeout(fireComplete, 1600);
      return;
    }
    setPhase("opening");
    const engine = engineRef.current ?? await enginePromise.current;
    if (!stageRef.current || completedRef.current) return; // skipped or exited while loading
    if (!engine) {
      setFallback("webp");
      setCssKey((key) => key + 1);
      finishTimer.current = setTimeout(fireComplete, 1600);
      return;
    }
    engine.setFace(faceRef.current);
    engine.play(fireComplete);
  }

  openRef.current = () => open();

  // claim-success / replay auto-play once the engine (or fallback) is up.
  const autoPlayedRef = useRef(false);
  useEffect(() => {
    if (!shouldAutoPlay || autoPlayedRef.current || dismissed) return;
    if (!engineReady && !fallback) return;
    autoPlayedRef.current = true;
    void open();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldAutoPlay, engineReady, fallback, dismissed]);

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
      finishTimer.current = setTimeout(fireComplete, 1600);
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
      if (!mod || !stageRef.current) return;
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
        <p className="gift-experience__hint">{zh ? "点击礼盒开启" : "Tap the gift box to open"}</p>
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
          {openedActions ?? (onExit ? (
            <button type="button" className="portal-giftcard-unbox__action" onClick={dismiss}>
              <Gift aria-hidden="true" />
              {continueText}
            </button>
          ) : null)}
        </>
      ) : null}
    </div>
  );

  const stageProps = {
    ref: stageRef,
    role: "group",
    "aria-label": zh ? "Flink 礼品卡" : "Flink gift card",
    "data-theme": snapshot.themeId,
    "data-packaging": snapshot.packagingId,
    "data-theme-version": snapshot.themeVersion,
    "data-nova-theme": config.novaTheme,
    "data-mode": mode,
    "data-fullscreen": "true",
    "data-phase": phase,
    "data-sound": soundOn ? "on" : "off",
    style: config.cssVars as CSSProperties,
    tabIndex: phase === "idle" && !shouldAutoPlay ? 0 : undefined,
    onKeyDown: (event: React.KeyboardEvent) => {
      if ((event.key === "Enter" || event.key === " ")
        && phaseRef.current === "idle" && !shouldAutoPlay) {
        event.preventDefault();
        void open();
      }
    },
    onPointerDown: (event: React.PointerEvent) => {
      tapRef.current = { x: event.clientX, y: event.clientY };
    },
    onClick: (event: React.MouseEvent) => {
      // The gift box itself is the open control (no capsule button):
      // a tap (not a drag-rotate) inside the box bounds opens it.
      // Engine tap handling covers the GL path too; open() is
      // phase-guarded, and this covers pre-engine + fallback.
      if (phaseRef.current !== "idle" || shouldAutoPlay) return;
      if ((event.target as HTMLElement).closest("button, nav, a")) return;
      const down = tapRef.current;
      if (down && Math.abs(event.clientX - down.x) + Math.abs(event.clientY - down.y) > 9) return;
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      if (fallback) {
        const box = stage.querySelector(".gift-experience__fallback-box");
        const br = box?.getBoundingClientRect();
        if (!br || event.clientX < br.left || event.clientX > br.right
          || event.clientY < br.top || event.clientY > br.bottom) return;
      } else {
        const wide = rect.height <= 570 && rect.width / rect.height >= 1.3;
        const unit = wide
          ? Math.min(rect.width * 0.114, rect.height * 0.176)
          : Math.min(rect.width * 0.198, rect.height * 0.127, 186);
        const cx = rect.width / 2;
        const cy = rect.height * (wide ? 0.514 : 0.47);
        if (Math.abs(x - cx) > unit * 1.96 || Math.abs(y - cy) > unit * 1.98) return;
      }
      void open();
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
        <button
          type="button"
          className="gift-experience__fallback-box"
          aria-label={zh ? "开启礼盒" : "Open the gift box"}
          disabled={phase !== "idle" || shouldAutoPlay}
          onClick={() => void open()}
        >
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
        </button>
        <PortalGiftcardThemeCard
          locale={locale}
          theme={snapshot}
          headline={face.headline}
          detail={face.detail}
          badge={face.badge}
          unboxing={phase !== "idle"}
          unboxingKey={cssKey}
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
      data-sky-ready={skyReady || undefined}
      data-nova-layers="sky,field,gl,lights"
      data-bloom="true"
    >
      <canvas key={`sky-${snapshot.themeId}-${canvasGen}`} ref={skyRef} className="portal-giftcard-unbox__layer portal-giftcard-unbox__sky" aria-hidden="true" />
      <canvas key={`field-${snapshot.themeId}-${canvasGen}`} ref={fieldRef} className="portal-giftcard-unbox__layer" aria-hidden="true" />
      <canvas
        key={`${snapshot.themeId}-${canvasGen}`}
        ref={canvasRef}
        className="portal-giftcard-unbox__canvas"
        aria-hidden="true"
      />
      <canvas key={`lights-${snapshot.themeId}-${canvasGen}`} ref={lightsRef} className="portal-giftcard-unbox__layer portal-giftcard-unbox__lights" aria-hidden="true" />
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
