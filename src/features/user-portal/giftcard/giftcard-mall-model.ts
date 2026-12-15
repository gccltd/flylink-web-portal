// Gift card mall (P1) pure model: product projection + appearances.
//
// Products come from the real server catalog (commerce listOffers);
// nothing here hardcodes a price or a traffic amount. The mall
// re-presents catalog offers as giftable cards; purchase / my-gifts /
// reissue are wired to the backend (2026-12-14) and a claim link or
// QR is only ever shown from a confirmed purchase/reissue response
// (see portal-giftcard-mall.tsx).
//
// Appearances are decoupled from products: any appearance can wrap
// any product. The backend batch snapshot currently knows three
// theme ids (tech-future / cute-flink / black-gold), so only the
// three matching mall appearances carry a snapshotThemeId and can
// run the Nova dynamic preview. The other three (scene / hologram /
// festival) are shown with an explicit 待接入 status — no snapshot
// id is invented for them (P1-R2 honesty boundary). Card faces use
// the actual full card art (the same landscape faces the Nova
// opening shows), never a zoomed right-side crop: tech / cute /
// black-gold derive from the gift-experience card faces, scene
// from the fourth design card, hologram / festival reuse the
// nearest face. Mall assets are regenerated from the Nova source
// sheet (cards.png frames 728x432) with only the baked sample
// headline/slogan glyphs removed and the background continued —
// no mask overlay; the real headline renders in the source
// layout (「月卡 50GB·30天」 + theme slogan).

import type { PortalCoinOffer } from "../commerce/api-contract";
import type { PortalGiftcardThemeId } from "./giftcard-theme";

export type GiftcardMallCategory = "month" | "quarter" | "year" | "limited";

export type GiftcardMallProduct = {
  offerRef: string;
  category: GiftcardMallCategory;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  /** Catalog price in Coins (server value, never a local constant). */
  priceCoins: number;
  /** Plan offers: monthly traffic; data packs: total traffic. */
  trafficGb: number | null;
  durationDays: number | null;
  neverExpires: boolean;
  /** Server discount for this offer, basis points (0 = none). */
  discountBasisPoints: number;
};

export function giftcardMallCategoryOf(offer: PortalCoinOffer): GiftcardMallCategory {
  if (offer.category === "data_pack") return "limited";
  const days = offer.delivery.durationDays;
  if (days <= 31) return "month";
  if (days <= 100) return "quarter";
  return "year";
}

export function giftcardMallProductOf(offer: PortalCoinOffer): GiftcardMallProduct {
  const plan = offer.category === "plan" ? offer.delivery : null;
  const pack = offer.category === "data_pack" ? offer.delivery : null;
  return {
    offerRef: offer.offerRef,
    category: giftcardMallCategoryOf(offer),
    titleZh: offer.title.zh,
    titleEn: offer.title.en,
    summaryZh: offer.summary.zh,
    summaryEn: offer.summary.en,
    priceCoins: offer.baseCoinUnits,
    trafficGb: plan ? plan.monthlyTrafficGb : pack ? pack.trafficGb : null,
    durationDays: plan ? plan.durationDays : null,
    neverExpires: pack ? pack.neverExpires : false,
    discountBasisPoints: plan ? plan.discountBasisPoints : 0,
  };
}


const CATEGORY_NAME: Record<GiftcardMallCategory, { zh: string; en: string }> = {
  month: { zh: "月度", en: "Monthly" },
  quarter: { zh: "季度", en: "Quarterly" },
  year: { zh: "年度", en: "Yearly" },
  limited: { zh: "限定", en: "Limited" },
};

/** Card name in the 「50GB 月度礼品卡」 shape, derived from catalog
 * traffic + category only; falls back to the server title. */
export function giftcardMallDisplayName(product: GiftcardMallProduct, zh: boolean): string {
  if (product.trafficGb === null) return zh ? product.titleZh : product.titleEn;
  const category = CATEGORY_NAME[product.category][zh ? "zh" : "en"];
  return zh
    ? `${product.trafficGb}GB ${category}礼品卡`
    : `${product.trafficGb}GB ${category} Gift Card`;
}

/** Traffic headline rendered dynamically on the card face, in the
 * Nova source layout: 「月卡 50GB·30天」 (category + traffic +
 * duration from catalog fields only). Multi-month plans state the
 * monthly quota explicitly so the number is never read as a total. */
const CATEGORY_CARD_NAME: Record<GiftcardMallCategory, { zh: string; en: string }> = {
  month: { zh: "月卡", en: "Monthly" },
  quarter: { zh: "季卡", en: "Quarterly" },
  year: { zh: "年卡", en: "Yearly" },
  limited: { zh: "流量卡", en: "Data card" },
};

export function giftcardMallTrafficLabel(product: GiftcardMallProduct, zh: boolean): string {
  if (product.trafficGb === null) return zh ? product.titleZh : product.titleEn;
  const name = CATEGORY_CARD_NAME[product.category][zh ? "zh" : "en"];
  if (product.category === "limited") {
    return zh
      ? `${name} ${product.trafficGb}GB${product.neverExpires ? "·不过期" : ""}`
      : `${name} ${product.trafficGb}GB${product.neverExpires ? " · never expires" : ""}`;
  }
  const quota = product.category === "month"
    ? `${product.trafficGb}GB`
    : zh ? `${product.trafficGb}GB/月` : `${product.trafficGb}GB/mo`;
  const days = product.durationDays;
  if (!days) return `${name} ${quota}`;
  return zh ? `${name} ${quota}·${days}天` : `${name} ${quota} · ${days} days`;
}

/** Short plan-pill label in the editor (「100GB/月」); the card
 * face itself uses the Nova source headline above. */
export function giftcardMallPlanPillLabel(product: GiftcardMallProduct, zh: boolean): string {
  if (product.trafficGb === null) return zh ? product.titleZh : product.titleEn;
  if (product.category === "limited") return `${product.trafficGb}GB`;
  return zh ? `${product.trafficGb}GB/月` : `${product.trafficGb}GB/mo`;
}

/** What the recipient gets, from catalog fields only. */
export function giftcardMallFriendBenefit(product: GiftcardMallProduct, zh: boolean): string {
  if (product.trafficGb === null) return zh ? product.titleZh : product.titleEn;
  if (product.category === "limited") {
    const base = zh ? `${product.trafficGb}GB 流量` : `${product.trafficGb}GB data`;
    return product.neverExpires ? `${base} · ${zh ? "不过期" : "never expires"}` : base;
  }
  const category = CATEGORY_NAME[product.category][zh ? "zh" : "en"];
  return zh
    ? `${product.trafficGb}GB/月 · ${category}套餐`
    : `${product.trafficGb}GB/mo · ${category} plan`;
}

export type GiftcardMallAppearanceId =
  | "tech-future"
  | "scene"
  | "cute-animal"
  | "black-business"
  | "hologram"
  | "festival";

export type GiftcardMallAppearance = {
  id: GiftcardMallAppearanceId;
  nameZh: string;
  nameEn: string;
  /** Backend snapshot theme id, or null while unregistered （待接入）.
   * Only non-null appearances may run the Nova dynamic preview or be
   * purchased; pending appearances disable buying. */
  snapshotThemeId: PortalGiftcardThemeId | null;
  /** Actual full card face art (landscape WebP regenerated from
   * the Nova source sheet cards.png; baked sample headline/slogan
   * glyphs removed, background continued, no mask overlay). The
   * real headline + theme slogan render on top in source layout —
   * no price/traffic/QR is baked into the rendered card. */
  art: string;
  /** Theme slogan from the source card, under the headline. */
  sloganZh: string;
  sloganEn: string;
  /** Dynamic headline ink colour on this face. */
  ink: string;
  /** Card-face overlay gradient (presentation only). */
  gradient: string;
  accent: string;
};

export const GIFTCARD_MALL_APPEARANCES: readonly GiftcardMallAppearance[] = [
  {
    id: "tech-future", nameZh: "科技未来", nameEn: "Tech Future",
    snapshotThemeId: "tech-future", art: "/assets/giftcard-themes/card-tech-mall.webp",
    sloganZh: "高速·安全·全球畅连", sloganEn: "Fast · Secure · Global", ink: "#ffffff",
    gradient: "linear-gradient(135deg,#0b2a6b 0%,#2878f0 55%,#66e6ff 100%)",
    accent: "#2878f0",
  },
  {
    id: "scene", nameZh: "场景氛围", nameEn: "Scene Mood",
    snapshotThemeId: null, art: "/assets/giftcard-themes/card-scene-mall.webp",
    sloganZh: "安全·高速·全球覆盖", sloganEn: "Secure · Fast · Global coverage", ink: "#ffffff",
    gradient: "linear-gradient(135deg,#123a5c 0%,#2a9d8f 55%,#a7e8bd 100%)",
    accent: "#2a9d8f",
  },
  {
    id: "cute-animal", nameZh: "萌趣猫咪", nameEn: "Cute Cat",
    snapshotThemeId: "cute-flink", art: "/assets/giftcard-themes/card-pink-mall.webp",
    sloganZh: "轻松上网·全球畅连", sloganEn: "Easy browsing · Global", ink: "#27356b",
    gradient: "linear-gradient(135deg,#7b2d8b 0%,#e0459e 55%,#ffc2f2 100%)",
    accent: "#e0459e",
  },
  {
    id: "black-business", nameZh: "经典礼盒", nameEn: "Classic Gift Box",
    snapshotThemeId: "black-gold", art: "/assets/giftcard-themes/card-gold-mall.webp",
    sloganZh: "稳定可靠·全球加速·商务优选", sloganEn: "Reliable · Global acceleration · For business", ink: "#f5e7c8",
    gradient: "linear-gradient(135deg,#101114 0%,#2b2b30 55%,#8a6d3b 100%)",
    accent: "#b08d57",
  },
  {
    id: "hologram", nameZh: "全息科技", nameEn: "Hologram Tech",
    snapshotThemeId: null, art: "/assets/giftcard-themes/card-tech-mall.webp",
    sloganZh: "高速·安全·全球畅连", sloganEn: "Fast · Secure · Global", ink: "#ffffff",
    gradient: "linear-gradient(135deg,#1b1055 0%,#6846e9 55%,#66e6ff 100%)",
    accent: "#6846e9",
  },
  {
    id: "festival", nameZh: "节日限定", nameEn: "Festival Limited",
    snapshotThemeId: null, art: "/assets/giftcard-themes/card-gold-mall.webp",
    sloganZh: "稳定可靠·全球加速·商务优选", sloganEn: "Reliable · Global acceleration · For business", ink: "#f5e7c8",
    gradient: "linear-gradient(135deg,#5c0e14 0%,#c0392b 55%,#f5b041 100%)",
    accent: "#c0392b",
  },
];

export function giftcardMallAppearanceOf(
  id: GiftcardMallAppearanceId,
): GiftcardMallAppearance {
  return GIFTCARD_MALL_APPEARANCES.find((item) => item.id === id)
    ?? GIFTCARD_MALL_APPEARANCES[0];
}

/** Mall grid faces cycle the four actual design cards so every
 * product shows a real, distinct card face instead of whichever
 * appearance was last picked in the purchase drawer. Opening the
 * drawer presets that product's face as the chosen appearance. */
const PRODUCT_FACE_IDS: readonly GiftcardMallAppearanceId[] = [
  "tech-future", "cute-animal", "black-business", "scene",
];

export function giftcardMallProductAppearance(
  index: number,
): GiftcardMallAppearance {
  const id = PRODUCT_FACE_IDS[Math.abs(index) % PRODUCT_FACE_IDS.length];
  return giftcardMallAppearanceOf(id);
}
