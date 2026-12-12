import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Clock, Coins, Gift, TicketPercent, Wallet } from "lucide-react";
import {
  GIFTCARD_CODE_PATTERN,
  PortalGiftcardClientError,
  type PortalGiftcardClient,
  type PortalGiftcardErrorCode,
  type PortalGiftcardRedemption,
} from "./giftcard-client";

type Props = {
  locale: "zh" | "en";
  giftcardClient?: PortalGiftcardClient | null;
  sessionRef?: string | null;
  sessionGeneration?: number;
  /** Code captured from a `#portal=redeem&code=…` link, if any. */
  initialCode?: string | null;
  /** Called once the prefilled code has been consumed (success). */
  onCodeConsumed?: () => void;
  onSessionInvalid?: () => void;
  onOpenWallet?: () => void;
  onWalletMutation?: () => void;
};

type Failure = { code: PortalGiftcardErrorCode; retryAfterSeconds: number | null };

function formatDate(iso: string, zh: boolean): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

// Cookie-backed sessions share a transport marker; the generation key
// isolates the form (and any in-flight submit) per login, like the
// referral panel.
export function PortalGiftcardPanel(props: Props) {
  return (
    <PortalGiftcardContent
      key={`${props.sessionGeneration ?? 0}:${props.sessionRef ?? "none"}`}
      {...props}
    />
  );
}

function PortalGiftcardContent({
  locale,
  giftcardClient = null,
  sessionRef = null,
  initialCode = null,
  onCodeConsumed,
  onSessionInvalid,
  onOpenWallet,
  onWalletMutation,
}: Props) {
  const zh = locale === "zh";
  const [code, setCode] = useState(() =>
    initialCode && GIFTCARD_CODE_PATTERN.test(initialCode) ? initialCode : "");
  const [submitting, setSubmitting] = useState(false);
  // Two-step claim: the first click only asks for confirmation, so a
  // stray tap (or a link opened while signed in as someone else) never
  // spends the card. Only the confirm button calls the redeem endpoint.
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<PortalGiftcardRedemption | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const mutation = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const invalidSession = useRef(onSessionInvalid);
  useEffect(() => { invalidSession.current = onSessionInvalid; }, [onSessionInvalid]);
  useEffect(() => () => { controller.current?.abort(); }, []);

  const unavailable = !giftcardClient || !sessionRef;
  const trimmed = code.trim();
  const canSubmit = !unavailable && !submitting && GIFTCARD_CODE_PATTERN.test(trimmed);

  function requestConfirm(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setFailure(null);
    setResult(null);
    setConfirming(true);
  }

  async function submit() {
    if (!giftcardClient || !sessionRef || mutation.current || !canSubmit) return;
    mutation.current = true;
    setSubmitting(true);
    setFailure(null);
    setResult(null);
    const pending = new AbortController();
    controller.current = pending;
    try {
      const redemption = await giftcardClient.redeem({
        sessionRef, code: trimmed, signal: pending.signal,
      });
      setConfirming(false);
      setResult(redemption);
      // The code is spent (or already was, on an idempotent replay):
      // clear it from the form and from the captured link state so it
      // is never resubmitted or left on screen.
      setCode("");
      onCodeConsumed?.();
      if (redemption.status === "credited" && redemption.kind === "coins") {
        onWalletMutation?.();
      }
    } catch (error) {
      const known = error instanceof PortalGiftcardClientError;
      const failureCode = known ? error.code : "request_failed";
      if (failureCode === "request_aborted") return;
      setConfirming(false);
      setFailure({
        code: failureCode,
        retryAfterSeconds: known ? error.retryAfterSeconds : null,
      });
      if (failureCode === "invalid_session") invalidSession.current?.();
    } finally {
      mutation.current = false;
      setSubmitting(false);
      if (controller.current === pending) controller.current = null;
    }
  }

  const failureCopy = failure ? {
    // Generic on purpose: never reveal whether the code exists, was
    // used, expired, or is limited to another audience.
    invalid_code: zh
      ? "礼品卡码无效或已过期，请检查后重试。"
      : "This gift card code is invalid or expired. Check it and try again.",
    rate_limited: zh
      ? `尝试次数过多，请${failure.retryAfterSeconds ? `约 ${failure.retryAfterSeconds} 秒后` : "稍后"}再试。`
      : `Too many attempts. Try again ${failure.retryAfterSeconds ? `in about ${failure.retryAfterSeconds} seconds` : "later"}.`,
    not_enabled: zh
      ? "礼品卡领取尚未启用，敬请期待。"
      : "Gift card redemption is not enabled yet.",
    invalid_session: zh
      ? "登录状态已失效，请重新登录后再领取。"
      : "Your session has expired. Sign in again to redeem.",
    request_failed: zh
      ? "领取请求失败，请稍后重试。重复提交同一张卡不会重复到账。"
      : "The redemption request failed. Try again later; resubmitting the same card will not credit twice.",
    request_aborted: "",
  }[failure.code] : "";

  const queued = result?.subscriptionUsage
    ? Date.parse(result.subscriptionUsage.validFrom) > Date.now() + 60_000
    : false;

  return (
    <section className="portal-giftcard-center" aria-label={zh ? "礼品卡领取" : "Gift card redemption"}>
      <div className="portal-giftcard-card">
        <div className="portal-giftcard-card__head">
          <h2>
            <TicketPercent aria-hidden="true" />
            {zh ? "领取礼品卡" : "Redeem a gift card"}
          </h2>
          <p>
            {zh
              ? "输入礼品卡码，Coins 或订阅将直接发放到当前账户。订阅卡如与现有套餐重叠，会排队在现有套餐之后生效。"
              : "Enter a gift card code and the Coins or subscription will be credited to this account. A subscription card that overlaps your current plan is queued to start after it."}
          </p>
        </div>

        {unavailable ? (
          <p className="portal-giftcard-notice" role="status">
            {zh ? "礼品卡领取尚未启用，敬请期待。" : "Gift card redemption is not enabled yet."}
          </p>
        ) : (
          <form className="portal-giftcard-form" onSubmit={requestConfirm}>
            <label className="portal-giftcard-field">
              <span>{zh ? "礼品卡码" : "Gift card code"}</span>
              <span className="portal-giftcard-input-box">
                <Gift aria-hidden="true" />
                <input
                  type="text"
                  value={code}
                  onChange={(event) => {
                    setCode(event.target.value);
                    setFailure(null);
                    setConfirming(false);
                  }}
                  placeholder={zh ? "请输入 32 位礼品卡码" : "Enter the 32-character code"}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={64}
                  disabled={submitting || confirming}
                  aria-invalid={failure?.code === "invalid_code" || undefined}
                />
              </span>
            </label>
            <button
              type="submit"
              className="portal-giftcard-btn portal-giftcard-btn--primary"
              disabled={!canSubmit || confirming}
            >
              {zh ? "立即领取" : "Redeem now"}
            </button>
          </form>
        )}

        {confirming && !unavailable ? (
          <div className="portal-giftcard-confirm" role="group"
            aria-label={zh ? "确认领取" : "Confirm redemption"}>
            <p>
              {zh
                ? "确认将这张礼品卡领取到当前登录账号？领取后将直接发放，面额与有效期以到账结果为准。"
                : "Claim this gift card to the account you are signed in with? It will be credited right away; the amount and validity are shown once credited."}
            </p>
            <div className="portal-giftcard-confirm__actions">
              <button
                type="button"
                className="portal-giftcard-btn portal-giftcard-btn--primary"
                disabled={submitting}
                onClick={() => void submit()}
              >
                {submitting
                  ? (zh ? "领取中…" : "Redeeming…")
                  : (zh ? "确认领取" : "Confirm claim")}
              </button>
              <button
                type="button"
                className="portal-giftcard-btn portal-giftcard-btn--secondary"
                disabled={submitting}
                onClick={() => setConfirming(false)}
              >
                {zh ? "返回修改" : "Back"}
              </button>
            </div>
          </div>
        ) : null}

        {failure && failureCopy ? (
          <p className="portal-giftcard-notice portal-giftcard-notice--error" role="alert">
            {failureCopy}
          </p>
        ) : null}

        {result && result.status === "credited" && result.kind === "coins" ? (
          <div className="portal-giftcard-result" role="status">
            <CheckCircle2 aria-hidden="true" />
            <div>
              <strong>
                {zh
                  ? `领取成功，${result.amountUnits ?? 0} Coins 已到账`
                  : `Redeemed — ${result.amountUnits ?? 0} Coins credited`}
              </strong>
              {result.title ? <p>{result.title}</p> : null}
              {result.coinsUsage ? (
                <p>
                  {zh
                    ? `可用 ${result.coinsUsage.availableUnits} Coins，有效期至 ${formatDate(result.coinsUsage.expiresAt, zh)}。`
                    : `${result.coinsUsage.availableUnits} Coins available, valid until ${formatDate(result.coinsUsage.expiresAt, zh)}.`}
                </p>
              ) : null}
              {onOpenWallet ? (
                <button
                  type="button"
                  className="portal-giftcard-btn portal-giftcard-btn--secondary"
                  onClick={onOpenWallet}
                >
                  <Wallet aria-hidden="true" />
                  {zh ? "查看钱包" : "View wallet"}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {result && result.status === "credited" && result.kind === "subscription" ? (
          <div className="portal-giftcard-result" role="status">
            <CheckCircle2 aria-hidden="true" />
            <div>
              <strong>
                {queued
                  ? (zh ? "领取成功，订阅已排队" : "Redeemed — subscription queued")
                  : (zh ? "领取成功，订阅已生效" : "Redeemed — subscription active")}
              </strong>
              {result.title ? <p>{result.title}</p> : null}
              {result.subscriptionUsage ? (
                <p>
                  {queued
                    ? (zh
                      ? `将在现有套餐之后生效：${formatDate(result.subscriptionUsage.validFrom, zh)} 至 ${formatDate(result.subscriptionUsage.validUntil, zh)}。`
                      : `Starts after your current plan: ${formatDate(result.subscriptionUsage.validFrom, zh)} to ${formatDate(result.subscriptionUsage.validUntil, zh)}.`)
                    : (zh
                      ? `有效期：${formatDate(result.subscriptionUsage.validFrom, zh)} 至 ${formatDate(result.subscriptionUsage.validUntil, zh)}。`
                      : `Valid ${formatDate(result.subscriptionUsage.validFrom, zh)} to ${formatDate(result.subscriptionUsage.validUntil, zh)}.`)}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {result && result.status !== "credited" ? (
          <div className="portal-giftcard-result" role="status">
            <Clock aria-hidden="true" />
            <div>
              <strong>{zh ? "已受理，正在发放" : "Accepted — crediting in progress"}</strong>
              <p>
                {zh
                  ? "礼品卡已领取，发放完成后将自动到账，无需重复提交。"
                  : "Your card has been claimed and will be credited automatically. No need to submit again."}
              </p>
            </div>
          </div>
        ) : null}

        <p className="portal-giftcard-note">
          <Coins aria-hidden="true" />
          {zh
            ? "每张礼品卡只能领取一次；Coins 到账后请在有效期内使用。"
            : "Each gift card can be redeemed once. Use credited Coins before they expire."}
        </p>
      </div>
    </section>
  );
}
