import type { PortalGiftcardPreview } from "./giftcard-client";

export function GiftcardPreviewTerms({ preview, locale }: {
  preview: PortalGiftcardPreview | null;
  locale: "zh" | "en";
}) {
  const zh = locale === "zh";
  if (!preview) {
    return (
      <p className="portal-giftcard-terms">
        {zh ? "暂未获取卡面信息，领取资格以兑换时核验为准。" : "Preview unavailable. Eligibility is checked at redemption."}
      </p>
    );
  }
  const audience = preview.audience === "registered"
    ? (zh ? "仅限活动开始前注册的账号" : "Accounts created before the campaign only")
    : preview.audience === "unregistered"
      ? (zh ? "仅限活动开始后新注册的账号" : "New accounts from the start of this campaign only")
      : preview.audience === "all"
        ? (zh ? "新老用户均可领取" : "New and existing accounts")
        : null;
  const deadline = new Date(preview.claimEndAt).toLocaleString(zh ? "zh-CN" : "en-US", {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
  });
  return (
    <p className="portal-giftcard-terms">
      {audience && <span>{audience}</span>}
      <span>{zh ? "领取截止 " : "Claim by "}<time dateTime={preview.claimEndAt}>{deadline}</time></span>
    </p>
  );
}
