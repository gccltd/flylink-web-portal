import { useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarClock, CheckCircle2, ChevronDown, Clock, Coins, Copy, Gift, Layers, LifeBuoy, Mail, Wallet } from "lucide-react";
import {
  GIFTCARD_CODE_PATTERN,
  PortalGiftcardClientError,
  type PortalGiftcardClient,
  type PortalGiftcardErrorCode,
  type PortalGiftcardPreview,
  type PortalGiftcardRedemption,
} from "./giftcard-client";
import { giftcardPreviewCopy } from "./giftcard-preview-copy";
import { GiftcardPreviewTerms } from "./giftcard-preview-terms";
import { PortalGiftcardThemeCard } from "./portal-giftcard-theme-card";
import { PortalGiftcardUnbox } from "./portal-giftcard-unbox";

type Props = {
  locale: "zh" | "en";
  giftcardClient?: PortalGiftcardClient | null;
  sessionRef?: string | null;
  sessionGeneration?: number;
  /** Code captured from a `#portal=redeem&code=…` link, if any. */
  initialCode?: string | null;
  /** Same-code handoff from the landing. This can only skip animation. */
  alreadyOpened?: boolean;
  preview?: PortalGiftcardPreview | null;
  onOpened?: () => void;
  /** Masked by the account shell before display. */
  accountLabel?: string;
  /** Called once the prefilled code has been consumed (success). */
  onCodeConsumed?: () => void;
  onSessionInvalid?: () => void;
  onOpenWallet?: () => void;
  /** Existing support-center jump; switches to the global support
   * popup once that lands on main. */
  onOpenSupport?: () => void;
  onWalletMutation?: () => void;
  /** Jump to the account overview after a credited redemption. */
  onOpenOverview?: () => void;
  /** Arrival summary for the overview banner (credited only). */
  onCredited?: (summary: string) => void;
};

type Failure = { code: PortalGiftcardErrorCode; retryAfterSeconds: number | null };

function formatDate(iso: string, zh: boolean): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

function queuedNote(redemption: PortalGiftcardRedemption, zh: boolean): string {
  const queued = redemption.subscriptionUsage
    ? Date.parse(redemption.subscriptionUsage.validFrom) > Date.now() + 60_000
    : false;
  return zh ? (queued ? "排队生效" : "生效") : (queued ? "queued" : "active");
}

// A 202 also covers terminal states. Unknown outcomes need checking.
function deliveryNotice(status: string, zh: boolean) {
  if (status === "pending" || status === "processing") {
    return {
      badge: zh ? "发放中" : "In progress",
      title: zh ? "已受理，正在发放" : "Accepted — crediting in progress",
      detail: zh ? "请稍后查看到账情况，无需重复提交。" : "Check your balance or plan later. No need to resubmit.",
      support: false,
    };
  }
  if (status === "failed") {
    return {
      badge: zh ? "待重试" : "Retry pending",
      title: zh ? "暂未发放成功" : "Credit delayed",
      detail: zh ? "系统将重试发放，无需重复提交。" : "The system will retry. No need to resubmit.",
      support: false,
    };
  }
  const expired = status === "expired";
  return {
    badge: expired ? (zh ? "已过期" : "Expired") : (zh ? "待核对" : "Under review"),
    title: expired
      ? (zh ? "本次兑换已过期" : "Redemption expired")
      : (zh ? "发放结果待核对" : "Credit needs review"),
    detail: expired
      ? (zh ? "本次兑换未到账。如有疑问，请联系支持中心。" : "No credit was issued. Contact support for help.")
      : (zh ? "请联系支持中心核对发放记录，无需重复提交。" : "Contact support to check the result. No need to resubmit."),
    support: true,
  };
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
  alreadyOpened = false,
  preview = null,
  onOpened,
  accountLabel,
  onCodeConsumed,
  onSessionInvalid,
  onOpenWallet,
  onOpenSupport,
  onWalletMutation,
  onOpenOverview,
  onCredited,
}: Props) {
  const zh = locale === "zh";
  const [code, setCode] = useState(() =>
    initialCode && GIFTCARD_CODE_PATTERN.test(initialCode) ? initialCode : "");
  const [submitting, setSubmitting] = useState(false);
  // Two-step claim: the first click only asks for confirmation, so a
  // stray tap (or a link opened while signed in as someone else) never
  // spends the card. Only the confirm button calls the redeem endpoint.
  const [stage, setStage] = useState<"unbox" | "form" | "confirm">(
    !code ? "form" : alreadyOpened ? "confirm" : "unbox");
  const confirming = stage === "confirm";
  const [result, setResult] = useState<PortalGiftcardRedemption | null>(null);
  const [previewFace, setPreviewFace] = useState<PortalGiftcardPreview | null>(code ? preview : null);
  // Keep a single request alive across unbox → confirm, even when skipped.
  // Manual edits drop the previous face and wait for explicit confirmation.
  const previewCode = stage === "form" ? "" : code.trim();
  useEffect(() => {
    if (!previewCode || previewFace || !giftcardClient?.previewFace) return;
    const controller = new AbortController();
    giftcardClient.previewFace(previewCode, controller.signal)
      .then((face) => { if (!controller.signal.aborted) setPreviewFace(face); })
      .catch(() => { /* A generic card must still allow explicit redemption. */ });
    return () => controller.abort();
  }, [giftcardClient, previewCode, previewFace]);
  const [unboxingKey, setUnboxingKey] = useState(0);
  const [celebrating, setCelebrating] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  // Gift-by-email (optional delivery): the holder may email this
  // card's claim link to a friend instead of redeeming it here.
  // Whoever holds the link can claim; the address never restricts
  // claiming. Until a mail provider is configured the Worker
  // answers 503 email_not_configured and the UI says so honestly,
  // offering the copyable claim link instead.
  const [giftEmailAddr, setGiftEmailAddr] = useState("");
  const [giftMessage, setGiftMessage] = useState("");
  const [giftState, setGiftState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "sent" }
    | { kind: "error"; code: PortalGiftcardErrorCode }
  >({ kind: "idle" });
  const [linkCopied, setLinkCopied] = useState(false);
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
    beginConfirm();
  }

  function beginConfirm() {
    setStage(canSubmit ? "confirm" : "form");
    setFailure(null);
    setResult(null);
  }

  async function submit() {
    if (!confirming || !giftcardClient || !sessionRef || mutation.current || !canSubmit) return;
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
      if (pending.signal.aborted) return;
      setStage("form");
      setPreviewFace(null);
      setResult(redemption);
      setUnboxingKey((key) => key + 1);
      // Nova celebration only on a fresh backend-confirmed credit;
      // replay/pending never celebrate, and dismissing it cannot
      // undo or repeat the redemption.
      setCelebrating(redemption.status === "credited" && !redemption.replayed);
      // The code is spent (or already was, on an idempotent replay):
      // clear it from the form and from the captured link state so it
      // is never resubmitted or left on screen.
      setCode("");
      onCodeConsumed?.();
      if (redemption.status === "credited" && redemption.kind === "coins") {
        onWalletMutation?.();
      }
      if (redemption.status === "credited" && !redemption.replayed) {
        onCredited?.(redemption.kind === "coins"
          ? (zh
            ? `${redemption.amountUnits ?? 0} Coins 已到账${redemption.coinsUsage ? `，有效期至 ${formatDate(redemption.coinsUsage.expiresAt, zh)}` : ""}。Coins 可在钱包查看余额，请在有效期内使用。`
            : `${redemption.amountUnits ?? 0} Coins credited${redemption.coinsUsage ? `, valid until ${formatDate(redemption.coinsUsage.expiresAt, zh)}` : ""}. Check your balance in the wallet and use them before expiry.`)
          : (zh
            ? `订阅已${queuedNote(redemption, zh)}。如与现有套餐重叠会排队在其之后生效，不会覆盖现有套餐。`
            : `Your subscription is ${queuedNote(redemption, zh)}. If it overlaps your current plan it is queued to start after it.`));
      }
    } catch (error) {
      const known = error instanceof PortalGiftcardClientError;
      const failureCode = known ? error.code : "request_failed";
      if (pending.signal.aborted || failureCode === "request_aborted") return;
      setStage("form");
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

  const claimLink = GIFTCARD_CODE_PATTERN.test(trimmed)
    ? `${window.location.origin}/#portal=redeem&code=${trimmed}`
    : "";
  const canGiftEmail = !unavailable && Boolean(giftcardClient?.giftEmail)
    && GIFTCARD_CODE_PATTERN.test(trimmed)
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(giftEmailAddr.trim())
    && giftState.kind !== "sending";

  async function sendGiftEmail() {
    if (!giftcardClient?.giftEmail || !sessionRef || !canGiftEmail) return;
    setGiftState({ kind: "sending" });
    try {
      await giftcardClient.giftEmail({
        sessionRef,
        code: trimmed,
        email: giftEmailAddr.trim(),
        message: giftMessage.trim(),
      });
      setGiftState({ kind: "sent" });
    } catch (error) {
      const code = error instanceof PortalGiftcardClientError
        ? error.code : "request_failed";
      if (code === "invalid_session") invalidSession.current?.();
      setGiftState({ kind: "error", code });
    }
  }

  async function copyClaimLink() {
    if (!claimLink) return;
    try {
      await navigator.clipboard.writeText(claimLink);
      setLinkCopied(true);
    } catch {
      setLinkCopied(false);
    }
  }

  const giftErrorCopy = giftState.kind === "error" ? {
    invalid_code: zh
      ? "这张礼品卡已不可领取（可能已被领取或已过期），邮件没有发出。"
      : "This card can no longer be claimed (already claimed or expired); nothing was sent.",
    invalid_email: zh
      ? "邮箱格式不正确，请检查后重试。"
      : "That email address looks invalid. Check it and try again.",
    email_not_configured: zh
      ? "邮件赠送暂未开通（发信服务未配置），邮件没有发出。可以复制领取链接自行发送给朋友。"
      : "Email gifting is not open yet (no mail provider configured); nothing was sent. Copy the claim link and send it yourself.",
    email_send_failed: zh
      ? "邮件发送失败，请稍后重试，或复制领取链接自行发送。"
      : "The email could not be sent. Try again later, or copy the claim link and send it yourself.",
    rate_limited: zh
      ? "发送次数过多，请稍后再试。"
      : "Too many sends. Try again later.",
    not_enabled: zh
      ? "邮件赠送暂未开放，敬请期待。"
      : "Email gifting is not open yet.",
    invalid_session: zh
      ? "登录状态已失效，请重新登录后再发送。"
      : "Your session has expired. Sign in again to send.",
    request_failed: zh
      ? "发送请求失败，请稍后重试。"
      : "The send request failed. Try again later.",
    insufficient_paid_coins: zh
      ? "已购 Coins 余额不足，邮件没有发出。"
      : "Not enough purchased Coins; nothing was sent.",
    offer_unavailable: zh
      ? "该商品暂不可购买，邮件没有发出。"
      : "That offer is unavailable; nothing was sent.",
    gift_not_found: zh
      ? "没有找到这张赠礼记录，邮件没有发出。"
      : "That gift record was not found; nothing was sent.",
    request_aborted: "",
  }[giftState.code] : "";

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
      ? "兑换暂未开放，敬请期待。"
      : "Gift card redemption is not open yet.",
    invalid_email: zh
      ? "邮箱格式不正确，请检查后重试。"
      : "That email address looks invalid. Check it and try again.",
    email_not_configured: zh
      ? "邮件赠送暂未开通（发信服务未配置），邮件没有发出。可以复制领取链接自行发送给朋友。"
      : "Email gifting is not open yet (no mail provider configured); nothing was sent. Copy the claim link and send it yourself.",
    email_send_failed: zh
      ? "邮件发送失败，请稍后重试，或复制领取链接自行发送。"
      : "The email could not be sent. Try again later, or copy the claim link and send it yourself.",
    invalid_session: zh
      ? "登录状态已失效，请重新登录后再兑换。"
      : "Your session has expired. Sign in again to redeem.",
    request_failed: zh
      ? "兑换请求失败，请稍后重试。重复提交同一张卡不会重复到账。"
      : "The redemption request failed. Try again later; resubmitting the same card will not credit twice.",
    insufficient_paid_coins: zh
      ? "已购 Coins 余额不足，请充值后再试。"
      : "Not enough purchased Coins. Top up and try again.",
    offer_unavailable: zh
      ? "该商品暂不可购买，请换一个商品再试。"
      : "That offer is unavailable. Choose another one.",
    gift_not_found: zh
      ? "没有找到这张赠礼记录。"
      : "That gift record was not found.",
    request_aborted: "",
  }[failure.code] : "";

  const face = giftcardPreviewCopy(previewFace, locale);
  const notice = result && result.status !== "credited" ? deliveryNotice(result.status, zh) : null;
  const cardTheme = result?.theme ?? previewFace?.theme;
  const cardHeadline = result?.status === "credited" && result.kind === "coins"
    ? `${result.amountUnits ?? 0} Coins`
    : result?.status === "credited" && result.kind === "subscription"
      ? (result.title ?? result.subscriptionUsage?.plan
        ?? (zh ? "订阅流量" : "Subscription traffic"))
      : notice?.title ?? face.headline;
  const cardDetail = result?.status === "credited" && result.kind === "coins"
    ? (result.title ?? (result.coinsUsage
      ? (zh
        ? `有效期至 ${formatDate(result.coinsUsage.expiresAt, zh)}`
        : `Valid until ${formatDate(result.coinsUsage.expiresAt, zh)}`)
      : null))
    : result?.status === "credited" && result.kind === "subscription" && result.subscriptionUsage
      ? (zh
        ? `${formatDate(result.subscriptionUsage.validFrom, zh)} 至 ${formatDate(result.subscriptionUsage.validUntil, zh)}`
        : `${formatDate(result.subscriptionUsage.validFrom, zh)} to ${formatDate(result.subscriptionUsage.validUntil, zh)}`)
      : notice ? result?.title : face.detail;
  const cardBadge = result?.status === "credited"
    ? result.replayed ? (zh ? "历史兑换" : "Previous redemption") : (zh ? "已到账" : "Credited")
    : notice?.badge ?? (zh ? "礼品卡" : "Gift Card");

  const queued = result?.subscriptionUsage
    ? Date.parse(result.subscriptionUsage.validFrom) > Date.now() + 60_000
    : false;

  const guideItems = zh ? [
    { icon: Gift, title: "礼品卡类型", text: "礼品卡可兑换 Coins 或订阅，具体类型、面额与有效期以卡面说明和兑换到账结果为准。" },
    { icon: Layers, title: "订阅生效规则", text: "订阅卡兑换后如与现有套餐重叠，会排队在现有套餐之后生效；无重叠时兑换成功即生效，生效区间以到账结果为准。" },
    { icon: Coins, title: "Coins 使用说明", text: "Coins 到账后请在有效期内使用，到期时间会在兑换结果中显示，也可在钱包中查看余额。" },
  ] : [
    { icon: Gift, title: "Card types", text: "Gift cards redeem for Coins or a subscription. The type, amount and validity follow the card terms and the credited result." },
    { icon: Layers, title: "Subscription start rules", text: "A subscription card that overlaps your current plan is queued to start after it; otherwise it starts as soon as it is credited. The credited result shows the exact window." },
    { icon: Coins, title: "Using Coins", text: "Use credited Coins before they expire. The expiry is shown in the redemption result and your balance is in the wallet." },
  ];

  const faqItems = zh ? [
    { q: "礼品卡可以兑换什么？", a: "可以兑换 Coins 或订阅，取决于卡的类型；面额、套餐与有效期以卡面说明和兑换到账结果为准。" },
    { q: "兑换后多久生效？", a: "Coins 兑换成功即到账；订阅无重叠时立即生效，与现有套餐重叠时排队在现有套餐之后生效。若结果显示正在发放，发放完成后会自动到账，无需重复提交。" },
    { q: "订阅卡与现有套餐如何衔接？", a: "兑换时如已有生效中的套餐，订阅卡会排队在其之后生效，排队区间会在兑换结果中显示，不会覆盖现有套餐。" },
    { q: "礼品卡可以重复使用吗？", a: "每张礼品卡只能兑换一次。重复提交同一张卡不会重复到账。" },
    { q: "礼品卡有有效期吗？", a: "有效期以卡面说明为准；兑换到的 Coins 也有使用期限，到期时间会在兑换结果中显示，请以账户实际到账信息为准。" },
    { q: "兑换失败常见原因？", a: "常见原因包括：礼品卡码输入有误或已过期、尝试次数过多、兑换暂未开放、登录状态失效。请核对卡码后重试；仍失败可前往支持中心提交工单。" },
  ] : [
    { q: "What can a gift card redeem?", a: "Coins or a subscription, depending on the card type. Amounts, plans and validity follow the card terms and the credited result." },
    { q: "How soon does it take effect?", a: "Coins are credited as soon as redemption succeeds. A subscription starts immediately when it does not overlap your plan, or is queued after it when it does. If the result shows crediting in progress, it lands automatically — no need to submit again." },
    { q: "How does a subscription card join my current plan?", a: "If a plan is already active, the card is queued to start after it; the queued window is shown in the result and your current plan is not overwritten." },
    { q: "Can a gift card be used more than once?", a: "Each gift card can be redeemed once. Resubmitting the same card will not credit twice." },
    { q: "Do gift cards expire?", a: "Validity follows the card terms. Credited Coins also have an expiry, shown in the redemption result — your account's credited details are authoritative." },
    { q: "Common reasons redemption fails?", a: "A mistyped or expired code, too many attempts, redemption not being open yet, or an expired session. Check the code and retry; if it still fails, contact support." },
  ];

  return (
    <section className="portal-giftcard-center" aria-label={zh ? "礼品卡兑换" : "Gift card redemption"}>
      <div className="portal-giftcard-main">
        <div className="portal-giftcard-card__head">
          <h2>{zh ? "礼品卡兑换" : "Redeem a gift card"}</h2>
          <p>
            {zh
              ? "使用礼品卡兑换 Coins 或订阅，兑换成功后将按规则发放至当前账户。"
              : "Redeem a gift card for Coins or a subscription; it is credited to this account under the card rules."}
          </p>
        </div>

        {celebrating && result ? (
          <PortalGiftcardUnbox
            key={unboxingKey}
            locale={locale}
            theme={result.theme}
            mode="claim-success"
            face={{
              brand: zh ? "Flink · 礼品卡" : "Flink · Gift Card",
              headline: cardHeadline,
              detail: cardDetail ?? null,
              badge: cardBadge,
            }}
            onOpened={() => {}}
            onExit={() => setCelebrating(false)}
          />
        ) : stage === "unbox" ? (
          <PortalGiftcardUnbox
            locale={locale}
            theme={cardTheme}
            face={{
              brand: zh ? "Flink · 礼品卡" : "Flink · Gift Card",
              ...face,
              badge: zh ? "待确认兑换" : "Confirm to redeem",
            }}
            onOpened={() => {
              onOpened?.();
              beginConfirm();
            }}
          />
        ) : (
          <PortalGiftcardThemeCard
            locale={locale}
            theme={cardTheme}
            headline={cardHeadline}
            detail={cardDetail}
            badge={cardBadge}
            unboxing={result?.status === "credited" && !result.replayed}
            unboxingKey={unboxingKey}
          />
        )}

        {stage === "unbox" ? (
          <p className="portal-giftcard-note" role="status">
            <Gift aria-hidden="true" />
            {zh
              ? "开启礼盒后确认使用，确认前不会入账。"
              : "Open the gift box, then confirm to use it. Nothing is credited before you confirm."}
          </p>
        ) : unavailable ? (
          <p className="portal-giftcard-notice" role="status">
            {zh ? "兑换暂未开放，敬请期待。" : "Gift card redemption is not open yet."}
          </p>
        ) : (
          <form className="portal-giftcard-form" onSubmit={requestConfirm}>
            <label className="portal-giftcard-field">
              <span>{zh ? "礼品卡码" : "Gift card code"}</span>
              <span className="portal-giftcard-row">
                <span className="portal-giftcard-input-box">
                  <Gift aria-hidden="true" />
                  <input
                    type="text"
                    value={code}
                    onChange={(event) => {
                      setCode(event.target.value);
                      setFailure(null);
                      setResult(null);
                      setPreviewFace(null);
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
                <button
                  type="submit"
                  className="portal-giftcard-btn portal-giftcard-btn--primary"
                  disabled={!canSubmit || confirming}
                >
                  {zh ? "立即兑换" : "Redeem now"}
                </button>
              </span>
            </label>
          </form>
        )}

        {confirming && !unavailable ? (
          <div className="portal-giftcard-confirm" role="group"
            aria-label={zh ? "确认兑换" : "Confirm redemption"}>
            <p>
              {zh
                ? "确认将这张礼品卡兑换到当前登录账号？"
                : "Redeem this gift card to the account you are signed in with?"}
              {accountLabel ? <> <strong>{accountLabel}</strong></> : null}
            </p>
            <GiftcardPreviewTerms preview={previewFace} locale={locale} />
            <div className="portal-giftcard-confirm__actions">
              <button
                type="button"
                className="portal-giftcard-btn portal-giftcard-btn--primary"
                disabled={submitting}
                onClick={() => void submit()}
              >
                {submitting
                  ? (zh ? "兑换中…" : "Redeeming…")
                  : (zh ? "确认兑换" : "Confirm redemption")}
              </button>
              <button
                type="button"
                className="portal-giftcard-btn portal-giftcard-btn--secondary"
                disabled={submitting}
                onClick={() => setStage("form")}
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
                {result.replayed
                  ? (zh ? "此卡此前已兑换，未重复发放" : "Already redeemed. No additional credit issued.")
                  : zh
                  ? `兑换成功，${result.amountUnits ?? 0} Coins 已到账`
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
              {result.creditedAt ? (
                <p>{zh ? `到账时间：${formatDate(result.creditedAt, zh)}` : `Credited: ${formatDate(result.creditedAt, zh)}`}</p>
              ) : null}
              <span className="portal-giftcard-result__actions">
                {onOpenOverview ? (
                  <button
                    type="button"
                    className="portal-giftcard-btn portal-giftcard-btn--primary"
                    onClick={onOpenOverview}
                  >
                    {zh ? "查看概览" : "View overview"}
                  </button>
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
              </span>
            </div>
          </div>
        ) : null}

        {result && result.status === "credited" && result.kind === "subscription" ? (
          <div className="portal-giftcard-result" role="status">
            <CheckCircle2 aria-hidden="true" />
            <div>
              <strong>
                {result.replayed
                  ? (zh ? "此卡此前已兑换，未重复发放" : "Already redeemed. No additional credit issued.")
                  : queued
                  ? (zh ? "兑换成功，订阅已排队" : "Redeemed — subscription queued")
                  : (zh ? "兑换成功，订阅已生效" : "Redeemed — subscription active")}
              </strong>
              {result.title ? <p>{result.title}</p> : null}
              {result.subscriptionUsage ? (
                <p>
                  {zh ? `套餐：${result.subscriptionUsage.plan}。` : `Plan: ${result.subscriptionUsage.plan}. `}
                  {queued
                    ? (zh
                      ? `将在现有套餐之后生效：${formatDate(result.subscriptionUsage.validFrom, zh)} 至 ${formatDate(result.subscriptionUsage.validUntil, zh)}。`
                      : `Starts after your current plan: ${formatDate(result.subscriptionUsage.validFrom, zh)} to ${formatDate(result.subscriptionUsage.validUntil, zh)}.`)
                    : (zh
                      ? `有效期：${formatDate(result.subscriptionUsage.validFrom, zh)} 至 ${formatDate(result.subscriptionUsage.validUntil, zh)}。`
                      : `Valid ${formatDate(result.subscriptionUsage.validFrom, zh)} to ${formatDate(result.subscriptionUsage.validUntil, zh)}.`)}
                </p>
              ) : null}
              {result.creditedAt ? (
                <p>{zh ? `确认时间：${formatDate(result.creditedAt, zh)}` : `Confirmed: ${formatDate(result.creditedAt, zh)}`}</p>
              ) : null}
              {onOpenOverview ? (
                <button
                  type="button"
                  className="portal-giftcard-btn portal-giftcard-btn--primary"
                  onClick={onOpenOverview}
                >
                  {zh ? "查看概览" : "View overview"}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {notice ? (
          <div className="portal-giftcard-result" role="status">
            {notice.support ? <LifeBuoy aria-hidden="true" /> : <Clock aria-hidden="true" />}
            <div>
              <strong>{notice.title}</strong>
              <p>{notice.detail}</p>
              {notice.support && onOpenSupport ? (
                <button type="button" className="portal-giftcard-btn portal-giftcard-btn--secondary" onClick={onOpenSupport}>
                  {zh ? "联系支持中心" : "Contact support"}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {!unavailable && giftcardClient?.giftEmail && !result ? (
          <div className="portal-giftcard-gift-email">
            <h3>
              <Mail aria-hidden="true" />
              {zh ? "赠送给朋友（可选邮箱）" : "Gift it to a friend (optional email)"}
            </h3>
            <p>
              {zh
                ? "不想自己兑换？可以把这张卡的领取链接发到朋友邮箱。邮箱只是投递方式：对方打开链接登录或注册即可领取，不必用该邮箱注册；谁拿到链接谁领取，请勿转发。"
                : "Rather gift this card? Email its claim link to a friend. Email is only a delivery channel: they open the link, sign in or register, and claim — no need to register with that address. Whoever holds the link can claim it, so do not forward it."}
            </p>
            <label className="portal-giftcard-field">
              <span>{zh ? "朋友邮箱" : "Friend's email"}</span>
              <span className="portal-giftcard-input-box">
                <Mail aria-hidden="true" />
                <input
                  type="email"
                  value={giftEmailAddr}
                  onChange={(event) => {
                    setGiftEmailAddr(event.target.value);
                    setGiftState({ kind: "idle" });
                  }}
                  placeholder={zh ? "friend@example.com" : "friend@example.com"}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={254}
                  disabled={giftState.kind === "sending"}
                />
              </span>
            </label>
            <label className="portal-giftcard-field">
              <span>{zh ? "留言（可选，最多 200 字）" : "Message (optional, up to 200 characters)"}</span>
              <span className="portal-giftcard-input-box">
                <input
                  type="text"
                  value={giftMessage}
                  onChange={(event) => setGiftMessage(event.target.value)}
                  placeholder={zh ? "例如：生日快乐！" : "e.g. Happy birthday!"}
                  maxLength={200}
                  disabled={giftState.kind === "sending"}
                />
              </span>
            </label>
            <span className="portal-giftcard-gift-email__actions">
              <button
                type="button"
                className="portal-giftcard-btn portal-giftcard-btn--primary"
                disabled={!canGiftEmail}
                onClick={() => void sendGiftEmail()}
              >
                {giftState.kind === "sending"
                  ? (zh ? "发送中…" : "Sending…")
                  : (zh ? "发送领取邮件" : "Send claim email")}
              </button>
              <button
                type="button"
                className="portal-giftcard-btn portal-giftcard-btn--secondary"
                disabled={!claimLink}
                onClick={() => void copyClaimLink()}
              >
                <Copy aria-hidden="true" />
                {linkCopied
                  ? (zh ? "链接已复制" : "Link copied")
                  : (zh ? "复制领取链接" : "Copy claim link")}
              </button>
            </span>
            {giftState.kind === "sent" ? (
              <p className="portal-giftcard-notice" role="status">
                {zh
                  ? "领取邮件已发送。提醒朋友尽快领取，礼品卡只能领取一次。"
                  : "Claim email sent. Ask your friend to claim soon — each card can be claimed once."}
              </p>
            ) : null}
            {giftState.kind === "error" && giftErrorCopy ? (
              <p className="portal-giftcard-notice portal-giftcard-notice--error" role="alert">
                {giftErrorCopy}
              </p>
            ) : null}
          </div>
        ) : null}

        <p className="portal-giftcard-note">
          <CalendarClock aria-hidden="true" />
          {zh
            ? "每张礼品卡只能兑换一次；Coins 到账后请在有效期内使用。"
            : "Each gift card can be redeemed once. Use credited Coins before they expire."}
        </p>
      </div>

      <aside className="portal-giftcard-side" aria-label={zh ? "兑换说明与常见问题" : "Redemption guide and FAQ"}>
        <h3 className="portal-giftcard-side__title">{zh ? "兑换说明" : "How it works"}</h3>
        <ul className="portal-giftcard-guide">
          {guideItems.map((item) => (
            <li key={item.title}>
              <span className="portal-giftcard-guide__icon"><item.icon aria-hidden="true" /></span>
              <div>
                <strong>{item.title}</strong>
                <p>{item.text}</p>
              </div>
            </li>
          ))}
        </ul>

        <h3 className="portal-giftcard-side__title">{zh ? "常见问题" : "FAQ"}</h3>
        <div className="portal-giftcard-faq">
          {faqItems.map((item) => (
            <details key={item.q}>
              <summary>
                <span>{item.q}</span>
                <ChevronDown aria-hidden="true" />
              </summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>

        {onOpenSupport ? (
          <button
            type="button"
            className="portal-giftcard-support"
            onClick={onOpenSupport}
          >
            <LifeBuoy aria-hidden="true" />
            {zh ? "还有其他问题？前往支持中心" : "Still need help? Visit the support center"}
          </button>
        ) : null}
      </aside>
    </section>
  );
}
