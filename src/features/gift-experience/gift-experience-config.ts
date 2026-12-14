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
  /** Sound score key in the Nova sound engine. */
  soundTheme: NovaGiftThemeId;
};

export const GIFT_EXPERIENCE_THEMES: Record<PortalGiftcardThemeId, GiftExperienceThemeConfig> = {
  "tech-future": {
    themeId: "tech-future",
    packagingId: "tech-hologram",
    novaTheme: "tech",
    engineIndex: 0,
    titleZh: "你有一份星际礼物",
    titleEn: "A stellar gift for you",
    cssVars: {
      "--gift-a": "#66e6ff", "--gift-b": "#a684ff",
      "--gift-button-a": "#157eef", "--gift-button-b": "#6846e9",
      "--gift-shine": "#4369ff", "--gift-surface": "#172761",
    },
    fallbackWebp: {
      base: "/assets/gift-experience/snap-tech-base.webp",
      lid: "/assets/gift-experience/snap-tech-lid.webp",
    },
    soundTheme: "tech",
  },
  "cute-flink": {
    themeId: "cute-flink",
    packagingId: "cute-robot",
    novaTheme: "pink",
    engineIndex: 1,
    titleZh: "你有一份樱花礼物",
    titleEn: "A blossom gift for you",
    cssVars: {
      "--gift-a": "#ffc2f2", "--gift-b": "#bd9aff",
      "--gift-button-a": "#e0459e", "--gift-button-b": "#9442ed",
      "--gift-shine": "#fa68d2", "--gift-surface": "#60204f",
    },
    fallbackWebp: {
      base: "/assets/gift-experience/snap-pink-base.webp",
      lid: "/assets/gift-experience/snap-pink-lid.webp",
    },
    soundTheme: "pink",
  },
  "black-gold": {
    themeId: "black-gold",
    packagingId: "blackgold-box",
    novaTheme: "gold",
    engineIndex: 2,
    titleZh: "你有一份鎏金礼物",
    titleEn: "A gilded gift for you",
    cssVars: {
      "--gift-a": "#fff0b7", "--gift-b": "#edab61",
      "--gift-button-a": "#d68e39", "--gift-button-b": "#98531c",
      "--gift-shine": "#ff9e36", "--gift-surface": "#56341c",
    },
    fallbackWebp: {
      base: "/assets/gift-experience/snap-gold-base.webp",
      lid: "/assets/gift-experience/snap-gold-lid.webp",
    },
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
