import { useState } from "react";
import { Coins, Gift, TicketPercent, Wifi } from "lucide-react";
import { GIFTCARD_CODE_PATTERN } from "./giftcard-client";

type Props = {
  locale: "zh" | "en";
  /** Code captured from a `#portal=redeem&code=…` link, if any. */
  capturedCode: string | null;
  /** Register route carrying the redeem return hash. */
  registerHref: string;
  /** A well-formed code typed on the landing joins the captured state. */
  onCodeCaptured: (code: string) => void;
  /** Focus/scroll to the sign-in form below the landing. */
  onSignIn: () => void;
};

// Public claim landing for gift card links / QR codes
// (web.flinkvpn.com/#portal=redeem&code=XXXX). Redemption always
// requires sign-in, so a signed-out visitor sees the card face and the
// sign-in / register paths here, then lands back on the redeem panel
// with the code still captured. There is no public preview endpoint,
// so the card face stays generic: it never invents an amount, a plan,
// or a validity window, and it never reveals whether a code exists,
// was used, or expired. The actual credit is shown after redemption.
export function PortalGiftcardClaimLanding({
  locale,
  capturedCode,
  registerHref,
  onCodeCaptured,
  onSignIn,
}: Props) {
  const zh = locale === "zh";
  const [typedCode, setTypedCode] = useState("");
  const typedValid = GIFTCARD_CODE_PATTERN.test(typedCode.trim());

  return (
    <section
      className="portal-giftcard-claim"
      aria-label={zh ? "礼品卡领取" : "Gift card claim"}
    >
      <div className="portal-giftcard-claim__face">
        <div className="portal-giftcard-claim__face-head">
          <span className="portal-giftcard-claim__brand">
            <TicketPercent aria-hidden="true" />
            {zh ? "礼品卡" : "Gift card"}
          </span>
          <span className="portal-giftcard-claim__badge">
            {zh ? "登录后领取" : "Sign in to claim"}
          </span>
        </div>
        <p className="portal-giftcard-claim__kinds">
          <span>
            <Coins aria-hidden="true" />
            Coins
          </span>
          <span>
            <Wifi aria-hidden="true" />
            {zh ? "订阅流量" : "Subscription traffic"}
          </span>
        </p>
        <p className="portal-giftcard-claim__face-note">
          {zh
            ? "面额与有效期以领取到账结果为准；订阅卡如与现有套餐重叠，会排队在现有套餐之后生效。"
            : "The amount and validity are shown once credited. A subscription card that overlaps your current plan is queued to start after it."}
        </p>
        {capturedCode ? (
          <p className="portal-giftcard-claim__code-state" role="status">
            <Gift aria-hidden="true" />
            {zh
              ? "礼品卡码已填入，登录后确认领取即可。"
              : "Your gift card code is filled in — sign in and confirm to claim."}
          </p>
        ) : (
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
        )}
      </div>

      <div className="portal-giftcard-claim__actions">
        <button
          type="button"
          className="portal-giftcard-claim__btn portal-giftcard-claim__btn--primary"
          onClick={onSignIn}
        >
          {zh ? "登录领取" : "Sign in to claim"}
        </button>
        <a
          className="portal-giftcard-claim__btn portal-giftcard-claim__btn--secondary"
          href={registerHref}
        >
          {zh ? "注册新账号领取" : "Register to claim"}
        </a>
      </div>
      <p className="portal-giftcard-claim__note">
        {zh
          ? "领取统一需要登录；注册或登录后会自动回到领取页，礼品卡码会保留。每张礼品卡只能领取一次。"
          : "Claiming requires an account. After registering or signing in you return here automatically with your code kept. Each gift card can be claimed once."}
      </p>
    </section>
  );
}
