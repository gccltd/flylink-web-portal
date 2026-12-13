import {
  PORTAL_PLAN_REGION_CODES,
  PORTAL_REGION_FLAGS,
  type PortalRegionCode
} from "./marketplace-regions-data";

const MAX_VISIBLE_FLAGS = 6;

export function MarketplaceRegionFlags({
  codes = PORTAL_PLAN_REGION_CODES,
  locale
}: {
  codes?: readonly PortalRegionCode[];
  locale: "zh" | "en";
}) {
  const known = codes.filter((code) => code in PORTAL_REGION_FLAGS);
  if (known.length === 0) return null;
  const visible = known.slice(0, MAX_VISIBLE_FLAGS);
  const hidden = known.slice(MAX_VISIBLE_FLAGS);
  const zh = locale === "zh";
  const nameOf = (code: PortalRegionCode) => PORTAL_REGION_FLAGS[code][locale];
  return (
    <div
      className="portal-marketplace-card__regions"
      aria-label={zh ? "支持地区" : "Supported regions"}
    >
      <span className="portal-marketplace-card__regions-label">
        {zh ? "覆盖地区" : "Regions"}
      </span>
      {visible.map((code) => (
        <img
          alt={nameOf(code)}
          className="portal-marketplace-card__flag"
          height={16}
          key={code}
          src={PORTAL_REGION_FLAGS[code].flag}
          title={nameOf(code)}
          width={24}
        />
      ))}
      {hidden.length > 0 ? (
        <span
          className="portal-marketplace-card__regions-more"
          title={hidden.map(nameOf).join(zh ? "、" : ", ")}
        >
          +{hidden.length}
        </span>
      ) : null}
    </div>
  );
}
