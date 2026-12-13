import { useEffect, useRef, useState } from "react";
import { Gift, LogIn, UserPlus, X } from "lucide-react";
import {
  createPortalGiftcardClient,
  GIFTCARD_CODE_PATTERN,
  type PortalGiftcardPreview,
} from "./giftcard-client";
import type { PortalGiftcardThemeSnapshot } from "./giftcard-theme";
import { PortalGiftcardThemeCard } from "./portal-giftcard-theme-card";
import { PortalGiftcardUnbox } from "./portal-giftcard-unbox";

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
  /**
   * Batch theme snapshot when known (e.g. from a preview response).
   * Signed-out visitors have no preview, so this is normally absent
   * and the default tech-future face renders.
   */
  theme?: PortalGiftcardThemeSnapshot | null;
};

// Public claim landing for gift card links / QR codes
// (web.flinkvpn.com/#portal=redeem&code=XXXX). Flow: unboxing first
// (face value from the unauthenticated preview), then a dedicated
// sign-in / register dialog; redemption itself always requires
// sign-in and an explicit confirm after login, so nothing is
// credited from this page. Preview failures keep the generic face
// and never reveal whether a code exists, was used, or expired.
export function PortalGiftcardClaimLanding({
  locale,
  capturedCode,
  registerHref,
  onCodeCaptured,
  onSignIn,
  theme = null,
}: Props) {
  const zh = locale === "zh";
  const [typedCode, setTypedCode] = useState("");
  const typedValid = GIFTCARD_CODE_PATTERN.test(typedCode.trim());
  const [preview, setPreview] = useState<PortalGiftcardPreview | null>(null);
  const [opened, setOpened] = useState(false);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPreview(null);
    setOpened(false);
    setAuthDialogOpen(false);
    if (!capturedCode || !GIFTCARD_CODE_PATTERN.test(capturedCode)) return;
    const controller = new AbortController();
    createPortalGiftcardClient()
      .previewFace?.(capturedCode, controller.signal)
      .then((face) => { if (!controller.signal.aborted) setPreview(face); })
      .catch(() => { /* generic face on any preview failure */ });
    return () => controller.abort();
  }, [capturedCode]);

  useEffect(() => {
    if (!authDialogOpen) return;
    dialogRef.current
      ?.querySelector<HTMLButtonElement>("[data-autofocus]")
      ?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAuthDialogOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [authDialogOpen]);

  const faceHeadline = preview === null
    ? (zh ? "Coins 或订阅流量" : "Coins or subscription traffic")
    : preview.kind === "coins"
      ? `${preview.amountUnits} Coins`
      : (zh
        ? `${preview.monthlyTrafficGb ? `${preview.monthlyTrafficGb}GB/月` : "订阅"}${preview.durationDays ? ` · ${preview.durationDays} 天` : ""}`
        : `${preview.monthlyTrafficGb ? `${preview.monthlyTrafficGb}GB/mo` : "Subscription"}${preview.durationDays ? ` · ${preview.durationDays} days` : ""}`);
  const faceDetail = preview === null
    ? (zh
      ? "面额与有效期以领取到账结果为准"
      : "Amount and validity are shown once credited")
    : preview.kind === "coins"
      ? `${preview.title}${preview.expiryDays
        ? (zh ? ` · 到账后 ${preview.expiryDays} 天内有效` : ` · valid ${preview.expiryDays} days after credit`)
        : ""}`
      : preview.title;
  const cardTheme = preview?.theme ?? theme;

  return (
    <section
      className="portal-giftcard-claim"
      aria-label={zh ? "礼品卡领取" : "Gift card claim"}
    >
      {capturedCode ? (
        <PortalGiftcardUnbox
          key={capturedCode}
          locale={locale}
          theme={cardTheme}
          face={{
            brand: zh ? "Flink · 礼品卡" : "Flink · Gift Card",
            headline: faceHeadline,
            detail: faceDetail,
            badge: zh ? "登录后领取" : "Sign in to claim",
          }}
          onOpened={() => {
            setOpened(true);
            setAuthDialogOpen(true);
          }}
          onDismiss={() => setAuthDialogOpen(true)}
        />
      ) : (
        <PortalGiftcardThemeCard
          locale={locale}
          theme={theme}
          headline={faceHeadline}
          detail={zh
            ? "面额与有效期以领取到账结果为准；订阅卡如与现有套餐重叠，会排队在现有套餐之后生效。"
            : "The amount and validity are shown once credited. A subscription card that overlaps your current plan is queued to start after it."}
          badge={zh ? "登录后领取" : "Sign in to claim"}
        />
      )}
      <div className="portal-giftcard-claim__code">
        {capturedCode ? (
          <p className="portal-giftcard-claim__code-state" role="status">
            <Gift aria-hidden="true" />
            {opened
              ? (zh
                ? "礼物已开启，登录或注册后确认领取即可到账。"
                : "Your gift is open — sign in or register, then confirm to claim.")
              : (zh
                ? "礼品卡码已填入，开启礼盒看看你的礼物。"
                : "Your gift card code is filled in — open the gift box to see your gift.")}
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

      {!capturedCode || opened ? (
        <div className="portal-giftcard-claim__actions">
          <button
            type="button"
            className="portal-giftcard-claim__btn portal-giftcard-claim__btn--primary"
            onClick={() => (capturedCode ? setAuthDialogOpen(true) : onSignIn())}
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
      ) : null}
      <p className="portal-giftcard-claim__note">
        {zh
          ? "领取统一需要登录；注册或登录后会自动回到领取页，礼品卡码会保留。每张礼品卡只能领取一次。"
          : "Claiming requires an account. After registering or signing in you return here automatically with your code kept. Each gift card can be claimed once."}
      </p>

      {authDialogOpen ? (
        <div
          className="portal-giftcard-auth-dialog__backdrop"
          onClick={() => setAuthDialogOpen(false)}
        >
          <div
            ref={dialogRef}
            className="portal-giftcard-auth-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={zh ? "登录或注册领取礼品卡" : "Sign in or register to claim"}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="portal-giftcard-auth-dialog__close"
              aria-label={zh ? "关闭" : "Close"}
              onClick={() => setAuthDialogOpen(false)}
            >
              <X aria-hidden="true" />
            </button>
            <span className="portal-giftcard-auth-dialog__brand">
              <Gift aria-hidden="true" />
              {zh ? "Flink · 礼品卡" : "Flink · Gift Card"}
            </span>
            <h2>{zh ? "你的礼物已开启" : "Your gift is open"}</h2>
            <p className="portal-giftcard-auth-dialog__face">
              <strong>{faceHeadline}</strong>
              <span>{faceDetail}</span>
            </p>
            <p className="portal-giftcard-auth-dialog__note">
              {zh
                ? "登录或注册后确认领取，礼物就会到账到你的账号。礼品卡码已保留，不用重新输入。"
                : "Sign in or register, then confirm — the gift lands in your account. Your code is kept, no need to re-enter it."}
            </p>
            <div className="portal-giftcard-auth-dialog__actions">
              <button
                type="button"
                data-autofocus
                className="portal-giftcard-claim__btn portal-giftcard-claim__btn--primary"
                onClick={() => {
                  setAuthDialogOpen(false);
                  onSignIn();
                }}
              >
                <LogIn aria-hidden="true" />
                {zh ? "登录领取" : "Sign in to claim"}
              </button>
              <a
                className="portal-giftcard-claim__btn portal-giftcard-claim__btn--secondary"
                href={registerHref}
              >
                <UserPlus aria-hidden="true" />
                {zh ? "注册新账号领取" : "Register to claim"}
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
