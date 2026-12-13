// Gift card batch theme snapshot (theme system v1).
//
// A batch carries a theme snapshot; preview / redeem responses may
// include it as themeId + themeVersion + packagingId, either flat on
// the payload or nested under `snapshot` (the backend is landing in
// parallel, so the reader is deliberately tolerant about placement).
// Anything missing or unknown resolves to the default tech-future
// theme: theming is presentation only and must never fail a claim,
// block redemption, or leak whether a code exists.

export type PortalGiftcardThemeId = "tech-future" | "cute-flink" | "black-gold";
export type PortalGiftcardPackagingId = "tech-hologram" | "cute-robot" | "blackgold-box";

export type PortalGiftcardThemeSnapshot = {
  themeId: PortalGiftcardThemeId;
  /** Normalized, e.g. "v1". Unknown versions still render the theme. */
  themeVersion: string;
  packagingId: PortalGiftcardPackagingId;
  /** True when the payload carried no usable theme and the default applied. */
  isFallback: boolean;
};

export const GIFTCARD_DEFAULT_THEME: PortalGiftcardThemeSnapshot = {
  themeId: "tech-future",
  themeVersion: "v1",
  packagingId: "tech-hologram",
  isFallback: true,
};

const THEME_PACKAGING: Record<PortalGiftcardThemeId, PortalGiftcardPackagingId> = {
  "tech-future": "tech-hologram",
  "cute-flink": "cute-robot",
  "black-gold": "blackgold-box",
};

const PACKAGING_THEME: Record<PortalGiftcardPackagingId, PortalGiftcardThemeId> = {
  "tech-hologram": "tech-future",
  "cute-robot": "cute-flink",
  "blackgold-box": "black-gold",
};

export const GIFTCARD_THEME_META: Record<PortalGiftcardThemeId, {
  labelZh: string;
  labelEn: string;
  taglineZh: string;
  taglineEn: string;
  art: string;
}> = {
  "tech-future": {
    labelZh: "科技未来",
    labelEn: "Tech Future",
    taglineZh: "全息礼盒 · 高速畅连",
    taglineEn: "Hologram gift box · fast everywhere",
    art: "/assets/giftcard-themes/tech-future.webp",
  },
  "cute-flink": {
    labelZh: "萌系 Flink",
    labelEn: "Cute Flink",
    taglineZh: "萌宠陪伴 · 轻松上网",
    taglineEn: "A cute companion for easy browsing",
    art: "/assets/giftcard-themes/cute-flink.webp",
  },
  "black-gold": {
    labelZh: "黑金臻选",
    labelEn: "Black & Gold",
    taglineZh: "黑金礼盒 · 商务优选",
    taglineEn: "Black-gold gift box · a premium pick",
    art: "/assets/giftcard-themes/black-gold.webp",
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function themeIdOf(value: unknown): PortalGiftcardThemeId | null {
  return value === "tech-future" || value === "cute-flink" || value === "black-gold"
    ? value
    : null;
}

function packagingIdOf(value: unknown): PortalGiftcardPackagingId | null {
  return value === "tech-hologram" || value === "cute-robot" || value === "blackgold-box"
    ? value
    : null;
}

function themeVersionOf(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < 1000) {
    return `v${value}`;
  }
  if (typeof value === "string") {
    const match = /^v?(\d{1,3})$/u.exec(value.trim());
    if (match) return `v${Number(match[1])}`;
  }
  return null;
}

// Keys a snapshot may hide under, in priority order. The search is
// bounded (depth 3, whitelisted keys) so an unrelated nested object in
// a response can never hijack the card face.
const NEST_KEYS = ["snapshot", "theme", "preview", "redemption", "card", "batch", "giftcard"] as const;

type Found = {
  themeId: PortalGiftcardThemeId | null;
  packagingId: PortalGiftcardPackagingId | null;
  themeVersion: string | null;
};

function collect(value: unknown, depth: number, found: Found): void {
  if (depth > 3) return;
  if (typeof value === "string") {
    // A bare theme id, or a JSON-encoded snapshot string.
    const bare = themeIdOf(value);
    if (bare && !found.themeId) found.themeId = bare;
    if (value.startsWith("{")) {
      try { collect(JSON.parse(value) as unknown, depth + 1, found); } catch { /* ignore */ }
    }
    return;
  }
  if (!isRecord(value)) return;
  found.themeId ??= themeIdOf(value.themeId);
  found.packagingId ??= packagingIdOf(value.packagingId);
  found.themeVersion ??= themeVersionOf(value.themeVersion);
  for (const key of NEST_KEYS) {
    if (key in value) collect(value[key], depth + 1, found);
  }
}

/**
 * Resolve any preview/redeem payload (or a bare theme id / snapshot
 * object) to a renderable theme. Unknown or missing input yields the
 * default tech-future theme with isFallback=true; never throws.
 */
export function resolveGiftcardTheme(input: unknown): PortalGiftcardThemeSnapshot {
  const found: Found = { themeId: null, packagingId: null, themeVersion: null };
  try {
    collect(input, 0, found);
  } catch {
    return { ...GIFTCARD_DEFAULT_THEME };
  }
  // themeId wins; a known packagingId alone still identifies its theme.
  const themeId = found.themeId
    ?? (found.packagingId ? PACKAGING_THEME[found.packagingId] : null);
  if (!themeId) return { ...GIFTCARD_DEFAULT_THEME };
  return {
    themeId,
    themeVersion: found.themeVersion ?? "v1",
    // Keep the snapshot's packaging when it belongs to this theme;
    // a mismatched/unknown packaging falls back to the theme's own.
    packagingId: found.packagingId && PACKAGING_THEME[found.packagingId] === themeId
      ? found.packagingId
      : THEME_PACKAGING[themeId],
    isFallback: false,
  };
}
