import { useEffect, useRef, useState } from "react";
import { Gift, Sparkles } from "lucide-react";
import {
  GIFTCARD_THEME_META,
  resolveGiftcardTheme,
  type PortalGiftcardThemeSnapshot,
} from "./giftcard-theme";

type Props = {
  locale: "zh" | "en";
  /** Resolved snapshot, a raw payload, or null/undefined for default. */
  theme?: PortalGiftcardThemeSnapshot | unknown;
  /** Dynamic headline (amount / plan / generic). Never baked into art. */
  headline: string;
  /** Dynamic detail line under the headline. */
  detail?: string | null;
  /** Status pill, e.g. "登录后领取" / "已到账". */
  badge?: string | null;
  /**
   * Unboxing controller: increment `unboxingKey` with `unboxing` true
   * to play the one-shot CSS opening animation. It is skippable,
   * silent (no audio is ever played), and collapses to the final
   * state under prefers-reduced-motion.
   */
  unboxing?: boolean;
  unboxingKey?: number;
  /** Parent owns the skip control (unbox wrapper fallback mode). */
  hideSkip?: boolean;
};

const UNBOXING_MS = 1500;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function PortalGiftcardThemeCard({
  locale,
  theme,
  headline,
  detail = null,
  badge = null,
  unboxing = false,
  unboxingKey = 0,
  hideSkip = false,
}: Props) {
  const zh = locale === "zh";
  const snapshot = resolveGiftcardTheme(theme);
  const meta = GIFTCARD_THEME_META[snapshot.themeId];
  const [phase, setPhase] = useState<"idle" | "opening" | "opened">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!unboxing || unboxingKey === 0) return;
    if (prefersReducedMotion()) {
      setPhase("opened");
      return;
    }
    setPhase("opening");
    timer.current = setTimeout(() => setPhase("opened"), UNBOXING_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [unboxing, unboxingKey]);

  function skip() {
    if (timer.current) clearTimeout(timer.current);
    setPhase("opened");
  }

  return (
    <div
      className="portal-giftcard-theme-card"
      data-theme={snapshot.themeId}
      data-packaging={snapshot.packagingId}
      data-theme-version={snapshot.themeVersion}
      data-phase={phase}
      role="img"
      aria-label={zh ? "Flink 礼品卡" : "Flink gift card"}
    >
      <span className="portal-giftcard-theme-card__glow" aria-hidden="true" />
      <img
        className="portal-giftcard-theme-card__art"
        src={meta.art}
        alt=""
        aria-hidden="true"
        draggable={false}
      />
      <span className="portal-giftcard-theme-card__shine" aria-hidden="true" />
      <span className="portal-giftcard-theme-card__burst" aria-hidden="true">
        <i /><i /><i /><i /><i /><i />
      </span>
      <div className="portal-giftcard-theme-card__body">
        <div className="portal-giftcard-theme-card__top">
          <span className="portal-giftcard-theme-card__brand">
            <Gift aria-hidden="true" />
            {zh ? "Flink 礼品卡" : "Flink Gift Card"}
          </span>
          {badge ? (
            <span className="portal-giftcard-theme-card__badge">{badge}</span>
          ) : null}
        </div>
        <p className="portal-giftcard-theme-card__headline">{headline}</p>
        {detail ? (
          <p className="portal-giftcard-theme-card__detail">{detail}</p>
        ) : null}
        <p className="portal-giftcard-theme-card__tagline">
          <Sparkles aria-hidden="true" />
          {zh ? meta.taglineZh : meta.taglineEn}
        </p>
      </div>
      {phase === "opening" && !hideSkip ? (
        <button
          type="button"
          className="portal-giftcard-theme-card__skip"
          onClick={skip}
        >
          {zh ? "跳过动画" : "Skip animation"}
        </button>
      ) : null}
    </div>
  );
}
