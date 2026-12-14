import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Gift, LogIn, UserPlus } from "lucide-react";
import {
  createPortalGiftcardClient,
  GIFTCARD_CODE_PATTERN,
  type PortalGiftcardPreview,
} from "./giftcard-client";
import { giftcardPreviewCopy } from "./giftcard-preview-copy";
import { GiftcardPreviewTerms } from "./giftcard-preview-terms";
import type { PortalGiftcardThemeSnapshot } from "./giftcard-theme";
import { PortalGiftcardThemeCard } from "./portal-giftcard-theme-card";
import { PortalGiftcardUnbox } from "./portal-giftcard-unbox";

type Props = {
  locale: "zh" | "en";
  capturedCode: string | null;
  registerHref: string;
  onCodeCaptured: (code: string) => void;
  onSignIn: () => void;
  alreadyOpened?: boolean;
  onOpened?: () => void;
  onPreview?: (face: PortalGiftcardPreview) => void;
  theme?: PortalGiftcardThemeSnapshot | null;
};

// This landing never redeems. The parent keys it by capturedCode so returning
// from registration can skip the stage without hiding a freshly opened card.
export function PortalGiftcardClaimLanding({
  locale,
  capturedCode,
  registerHref,
  onCodeCaptured,
  onSignIn,
  alreadyOpened = false,
  onOpened,
  onPreview,
  theme = null,
}: Props) {
  const zh = locale === "zh";
  const [typedCode, setTypedCode] = useState("");
  const typedValid = GIFTCARD_CODE_PATTERN.test(typedCode.trim());
  const [preview, setPreview] = useState<PortalGiftcardPreview | null>(null);
  const [showStage, setShowStage] = useState(!alreadyOpened);

  useEffect(() => {
    if (!capturedCode || !GIFTCARD_CODE_PATTERN.test(capturedCode)) return;
    const controller = new AbortController();
    createPortalGiftcardClient()
      .previewFace?.(capturedCode, controller.signal)
      .then((face) => {
        if (controller.signal.aborted) return;
        setPreview(face);
        onPreview?.(face);
      })
      .catch(() => { /* Do not disclose why a preview is unavailable. */ });
    return () => controller.abort();
  }, [capturedCode, onPreview]);

  const { headline, detail } = giftcardPreviewCopy(preview, locale);
  const badge = zh ? "登录后领取" : "Sign in to claim";
  const terms = <GiftcardPreviewTerms preview={preview} locale={locale} />;

  if (capturedCode && showStage) {
    return (
      <PortalGiftcardUnbox
        locale={locale}
        theme={preview?.theme ?? theme}
        face={{ brand: zh ? "Flink · 礼品卡" : "Flink · Gift Card", headline, detail, badge }}
        onOpened={() => { if (!alreadyOpened) onOpened?.(); }}
        openedActions={(
          <>
            {terms}
            <button
              type="button"
              className="portal-giftcard-unbox__action"
              onClick={() => {
                // Remove the fullscreen element and release the scroll lock
                // before focus, still within the tap for mobile keyboards.
                flushSync(() => setShowStage(false));
                onSignIn();
              }}
            >
              <LogIn aria-hidden="true" />
              {zh ? "登录领取" : "Sign in to claim"}
            </button>
            {preview?.audience !== "registered" && (
              <a className="portal-giftcard-unbox__register" href={registerHref}>
                <UserPlus aria-hidden="true" />
                {zh ? "注册新账号领取" : "Register to claim"}
              </a>
            )}
          </>
        )}
      />
    );
  }

  if (capturedCode) {
    return (
      <section className="portal-giftcard-claim portal-giftcard-summary" aria-label={zh ? "礼品卡领取" : "Gift card claim"}>
        <div className="portal-giftcard-summary__face" role="status">
          <Gift aria-hidden="true" />
          <div>
            <strong>Flink · {headline}</strong>
            <span>{detail}</span>
          </div>
        </div>
        {terms}
        <p className="portal-giftcard-claim__note">
          {zh ? "礼品卡码已保留。登录后核对账号和权益，确认后才会兑换。" : "Your code is saved. Review your account and gift after sign-in, then confirm to redeem."}
        </p>
      </section>
    );
  }

  return (
    <section className="portal-giftcard-claim" aria-label={zh ? "礼品卡领取" : "Gift card claim"}>
      <PortalGiftcardThemeCard
        locale={locale}
        theme={theme}
        headline={headline}
        detail={zh
          ? "面额与有效期以领取到账结果为准；订阅卡如与现有套餐重叠，会排队在现有套餐之后生效。"
          : "The amount and validity are shown once credited. A subscription card that overlaps your current plan is queued to start after it."}
        badge={badge}
      />
      <label className="portal-giftcard-claim__field">
        <span>{zh ? "礼品卡码" : "Gift card code"}</span>
        <input
          type="text"
          value={typedCode}
          onChange={(event) => {
            const next = event.target.value;
            setTypedCode(next);
            if (GIFTCARD_CODE_PATTERN.test(next.trim())) {
              onCodeCaptured(next.trim());
            }
          }}
          placeholder={zh ? "请输入 32 位礼品卡码" : "Enter the 32-character code"}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={64}
        />
        {typedCode.trim() && !typedValid ? (
          <span className="portal-giftcard-claim__field-hint">
            {zh
              ? "礼品卡码为 32 位，请检查后继续。"
              : "Gift card codes are 32 characters — check and continue."}
          </span>
        ) : null}
      </label>
      <div className="portal-giftcard-claim__actions">
        <button type="button" className="portal-giftcard-claim__btn portal-giftcard-claim__btn--primary" onClick={onSignIn}>
          {zh ? "登录领取" : "Sign in to claim"}
        </button>
        <a className="portal-giftcard-claim__btn portal-giftcard-claim__btn--secondary" href={registerHref}>
          {zh ? "注册新账号领取" : "Register to claim"}
        </a>
      </div>
      <p className="portal-giftcard-claim__note">
        {zh ? "注册或登录后会自动回到领取页。每张礼品卡只能领取一次。" : "Return here after sign-in or registration. Each gift card can be claimed once."}
      </p>
    </section>
  );
}
