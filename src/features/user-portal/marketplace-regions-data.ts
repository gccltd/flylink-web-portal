// Region flags for the marketplace (Yi, 2026-12-12): real flag artwork
// from the country-flag-icons library (MIT, see
// src/assets/flags/LICENSE-country-flag-icons.txt), localized as 3:2
// SVG files — never emoji flags, never AI redraws, never stretched or
// cropped, never a third-party CDN. Only the regions below are bundled
// (12 files, ~7.9 KB total) instead of the whole library.
//
// Which regions a plan actually supports is a server/node fact. The
// catalog offer contract (commerce/api-contract.ts) carries no region
// or node configuration today, and no other client config names the
// supported regions, so PORTAL_PLAN_REGION_CODES stays empty and no
// flag is shown rather than inventing coverage. When the backend
// exposes the real region list, fill this constant (or pass `codes`)
// and the row lights up with no other change.
import auFlag from "../../assets/flags/au.svg";
import caFlag from "../../assets/flags/ca.svg";
import deFlag from "../../assets/flags/de.svg";
import frFlag from "../../assets/flags/fr.svg";
import gbFlag from "../../assets/flags/gb.svg";
import hkFlag from "../../assets/flags/hk.svg";
import jpFlag from "../../assets/flags/jp.svg";
import krFlag from "../../assets/flags/kr.svg";
import nlFlag from "../../assets/flags/nl.svg";
import sgFlag from "../../assets/flags/sg.svg";
import twFlag from "../../assets/flags/tw.svg";
import usFlag from "../../assets/flags/us.svg";

export type PortalRegionCode =
  | "HK" | "JP" | "SG" | "US" | "TW" | "KR"
  | "GB" | "DE" | "FR" | "CA" | "AU" | "NL";

export const PORTAL_REGION_FLAGS: Record<
  PortalRegionCode,
  { zh: string; en: string; flag: string }
> = {
  HK: { zh: "中国香港", en: "Hong Kong", flag: hkFlag },
  JP: { zh: "日本", en: "Japan", flag: jpFlag },
  SG: { zh: "新加坡", en: "Singapore", flag: sgFlag },
  US: { zh: "美国", en: "United States", flag: usFlag },
  TW: { zh: "中国台湾", en: "Taiwan", flag: twFlag },
  KR: { zh: "韩国", en: "South Korea", flag: krFlag },
  GB: { zh: "英国", en: "United Kingdom", flag: gbFlag },
  DE: { zh: "德国", en: "Germany", flag: deFlag },
  FR: { zh: "法国", en: "France", flag: frFlag },
  CA: { zh: "加拿大", en: "Canada", flag: caFlag },
  AU: { zh: "澳大利亚", en: "Australia", flag: auFlag },
  NL: { zh: "荷兰", en: "Netherlands", flag: nlFlag }
};

// Server-confirmed supported regions only. Empty until the backend
// publishes the real node-region configuration (see header comment).
export const PORTAL_PLAN_REGION_CODES: readonly PortalRegionCode[] = [];

