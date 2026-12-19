// Gift Experience theme/packaging configuration (P2, data-driven).
//
// The backend batch snapshot is the source of truth and its IDs are
// NOT renamed: a batch created under themeId/packagingId/version v1
// keeps rendering exactly that theme forever (历史批次不变), even if
// the Nova presentation layer evolves. This module is the single
// mapping table from those snapshot IDs to the Nova presentation
// themes:
//
//   tech-future / tech-hologram  -> Nova "tech"  (星际蓝)
//   cute-flink  / cute-robot     -> Nova "pink"  (樱花粉, Flink robot)
//   black-gold  / blackgold-box  -> Nova "gold"  (曜石金)
//
// Admin already writes themeId + packagingId + themeVersion into the
// batch snapshot and preview/redeem return it, so the Portal only
// consumes the snapshot here — no new admin fields, no DB change, and
// the claim state machine is untouched. Unknown/missing snapshot data
// resolves to the default tech theme (presentation only; never blocks
// or leaks anything about a code).

import {
  resolveGiftcardTheme,
  type PortalGiftcardPackagingId,
  type PortalGiftcardThemeId,
  type PortalGiftcardThemeSnapshot,
} from "../user-portal/giftcard/giftcard-theme";
import { publicAssetUrl } from "../../shared/public-asset";

export type NovaGiftThemeId = "tech" | "pink" | "gold";
export type GiftExperienceMode = "preview" | "claim-success" | "replay";

export type GiftExperienceThemeConfig = {
  /** Backend snapshot theme id (stable, stored on the batch). */
  themeId: PortalGiftcardThemeId;
  /** Backend snapshot packaging id (stable, stored on the batch). */
  packagingId: PortalGiftcardPackagingId;
  /** Nova presentation theme this snapshot renders as. */
  novaTheme: NovaGiftThemeId;
  /** Engine palette index (tech=0, pink=1, gold=2). */
  engineIndex: 0 | 1 | 2;
  /** Stage headline per locale. Theme words live here, never on the card face. */
  titleZh: string;
  titleEn: string;
  /** CSS custom properties for the stage chrome (Nova layout.html). */
  cssVars: Record<string, string>;
  /** Offline WebP packaging frames for the no-WebGL fallback. */
  fallbackWebp: { base: string; lid: string };
  /** Original Nova illustrated card face (cards.png frame crop). */
  cardFaceArt: string;
  /** Sound score key in the Nova sound engine. */
  soundTheme: NovaGiftThemeId;
};

export const GIFT_EXPERIENCE_THEMES: Record<PortalGiftcardThemeId, GiftExperienceThemeConfig> = {
  "tech-future": {
    themeId: "tech-future",
    packagingId: "tech-hologram",
    novaTheme: "tech",
    engineIndex: 0,
    titleZh: "你收到一份神秘礼盒",
    titleEn: "A stellar gift for you",
    cssVars: {
      "--gift-a": "#66e6ff", "--gift-b": "#a684ff",
      "--gift-button-a": "#157eef", "--gift-button-b": "#6846e9",
      "--gift-shine": "#4369ff", "--gift-surface": "#172761",
    },
    fallbackWebp: {
      base: publicAssetUrl("/assets/gift-experience/snap-tech-base.webp"),
      lid: publicAssetUrl("/assets/gift-experience/snap-tech-lid.webp"),
    },
    cardFaceArt: publicAssetUrl("/assets/gift-experience/card-tech.webp"),
    soundTheme: "tech",
  },
  "cute-flink": {
    themeId: "cute-flink",
    packagingId: "cute-robot",
    novaTheme: "pink",
    engineIndex: 1,
    titleZh: "你收到一份神秘礼盒",
    titleEn: "A blossom gift for you",
    cssVars: {
      "--gift-a": "#ffc2f2", "--gift-b": "#bd9aff",
      "--gift-button-a": "#e0459e", "--gift-button-b": "#9442ed",
      "--gift-shine": "#fa68d2", "--gift-surface": "#60204f",
    },
    fallbackWebp: {
      base: publicAssetUrl("/assets/gift-experience/snap-pink-base.webp"),
      lid: publicAssetUrl("/assets/gift-experience/snap-pink-lid.webp"),
    },
    cardFaceArt: publicAssetUrl("/assets/gift-experience/card-pink.webp"),
    soundTheme: "pink",
  },
  "black-gold": {
    themeId: "black-gold",
    packagingId: "blackgold-box",
    novaTheme: "gold",
    engineIndex: 2,
    titleZh: "你收到一份神秘礼盒",
    titleEn: "A gilded gift for you",
    cssVars: {
      "--gift-a": "#fff0b7", "--gift-b": "#edab61",
      "--gift-button-a": "#d68e39", "--gift-button-b": "#98531c",
      "--gift-shine": "#ff9e36", "--gift-surface": "#56341c",
    },
    fallbackWebp: {
      base: publicAssetUrl("/assets/gift-experience/snap-gold-base.webp"),
      lid: publicAssetUrl("/assets/gift-experience/snap-gold-lid.webp"),
    },
    cardFaceArt: publicAssetUrl("/assets/gift-experience/card-gold.webp"),
    soundTheme: "gold",
  },
};

/** Nova timeline (seconds from the opening click), single source. */
export const GIFT_EXPERIENCE_TIMELINE = {
  chargeEnd: 0.85,
  lidBlast: 0.86,
  cardRise: 1.34,
  cardFlip: 2.02,
  cardSettle: 2.68,
  /** Celebration particles are fully faded before the card settles,
   *  so fireworks never cover the card face (Yi 实测遮挡;
   *  window matches the faithful sky/celebration layers). */
  celebrationFadeStart: 2.05,
  celebrationFadeEnd: 2.35,
  /** onComplete fires here (dialog/continue follows the settle). */
  completeAt: 3.4,
  end: 3.8,
} as const;

/**
 * Render-resolution budget for the Nova unboxing stage (clarity
 * upgrade, 2026-12-14; Yi: 前端模糊达不到视频效果).
 *
 * The old cap (~3M pixels, DPR ≤ 2) upscaled on most real screens:
 * a DPR-3 phone rendered at 2, a Retina 1920×1080 CSS stage at 1.2
 * instead of 2, and a 2560×1440 stage below CSS resolution (0.9).
 * Now the stage renders at native device pixels — DPR up to 3,
 * plus up to 1.25× supersampling on low-DPR desktop displays where
 * the budget allows — bounded by a pixel budget tiered on device
 * capability (≈4K on capable hardware, ≈half that on low-core /
 * low-memory devices). The engine's slow-frame adaptation still
 * steps the tier down from here, so a weak GPU degrades resolution
 * instead of frame rate; effects are never simplified.
 */
export function resolveGiftExperienceBaseDpr(input: {
  width: number;
  height: number;
  devicePixelRatio: number;
  hardwareConcurrency?: number;
  deviceMemory?: number;
}): number {
  const { width, height } = input;
  if (!(width > 0) || !(height > 0)) return 1;
  const native = input.devicePixelRatio > 0 ? input.devicePixelRatio : 1;
  // Native pixels first; supersample only low-DPR displays, where
  // 1 CSS px = 1 device px leaves shader edges visibly aliased.
  const cap = Math.min(3, native <= 1.5 ? native * 1.25 : native);
  const lowEnd = (input.hardwareConcurrency !== undefined
      && input.hardwareConcurrency > 0 && input.hardwareConcurrency <= 4)
    || (input.deviceMemory !== undefined
      && input.deviceMemory > 0 && input.deviceMemory <= 2);
  const budget = lowEnd ? 4_200_000 : 8_300_000;
  return Math.min(cap, Math.max(0.58, Math.sqrt(budget / (width * height))));
}

export type ResolvedGiftExperience = {
  snapshot: PortalGiftcardThemeSnapshot;
  config: GiftExperienceThemeConfig;
};

/**
 * Resolve any preview/redeem payload (or snapshot object, or explicit
 * theme/packaging props) to the presentation config. Explicit
 * theme/packaging props win over a payload snapshot; a mismatched
 * packaging falls back to the theme's own packaging (same rule as
 * resolveGiftcardTheme). Never throws.
 */
export function resolveGiftExperience(input: {
  theme?: PortalGiftcardThemeId | PortalGiftcardThemeSnapshot | null;
  packaging?: PortalGiftcardPackagingId | null;
  payload?: unknown;
} = {}): ResolvedGiftExperience {
  const explicit = input.theme || input.packaging
    ? {
      ...(typeof input.theme === "object" && input.theme ? input.theme : {}),
      ...(typeof input.theme === "string" ? { themeId: input.theme } : {}),
      ...(input.packaging ? { packagingId: input.packaging } : {}),
    }
    : null;
  const snapshot = resolveGiftcardTheme(explicit ?? input.payload ?? null);
  return { snapshot, config: GIFT_EXPERIENCE_THEMES[snapshot.themeId] };
}
