import type { PortalGiftcardPreview } from "./giftcard-client";

// The reveal, sign-in summary and confirmation all describe the same preview.
export function giftcardPreviewCopy(preview: PortalGiftcardPreview | null, locale: "zh" | "en") {
  const zh = locale === "zh";
  if (!preview) {
    return {
      headline: zh ? "Coins 或订阅流量" : "Coins or subscription traffic",
      detail: zh ? "面额与有效期以领取到账结果为准" : "Amount and validity are shown once credited",
    };
  }
  if (preview.kind === "coins") {
    const validity = preview.expiryDays
      ? (zh ? ` · 到账后 ${preview.expiryDays} 天内有效` : ` · valid ${preview.expiryDays} days after credit`)
      : "";
    return { headline: `${preview.amountUnits} Coins`, detail: preview.title + validity };
  }
  const plan = preview.monthlyTrafficGb
    ? `${preview.monthlyTrafficGb}${zh ? "GB/月" : "GB/mo"}`
    : (zh ? "订阅" : "Subscription");
  const duration = preview.durationDays ? ` · ${preview.durationDays}${zh ? " 天" : " days"}` : "";
  return { headline: plan + duration, detail: preview.title };
}
