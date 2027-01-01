import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock3,
  Coins,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { ModalFrame } from "../../../shared/public/modal-frame";
import { copyText } from "../../../shared/public/clipboard";

import {
  formatPortalRechargeCheckoutAmount,
  formatPortalRechargeCountdown,
  formatPortalRechargeDateTime,
  portalRechargePaymentMethodIconAsset,
  portalRechargePaymentMethodLabel,
} from "./portal-recharge-presentation";
import {
  canContinuePortalRechargeOrder,
  portalRechargePaymentTargetUrl,
} from "./portal-recharge-payment-handoff";
import { PortalRechargeOffers } from "./portal-recharge-offers";
import {
  PORTAL_RECHARGE_DETAILS_ESTIMATED_HEIGHT_PX,
  PORTAL_RECHARGE_DETAILS_MAX_HEIGHT_PX,
  resolvePortalRechargeDetailsPlacement,
  type PortalRechargeDetailsPlacement,
} from "./portal-recharge-details-placement";
import type { PortalRechargeModel } from "./use-portal-recharge";
import type { PortalRechargeOffer, PortalRechargeOrder } from "./portal-recharge-client";
import { portalAssetPath } from "../portal-entry";

type RechargeStatusTone = "neutral" | "pending" | "success" | "attention";

type RechargeStatusMeta = {
  description: string;
  note?: string;
  title: string;
  tone: RechargeStatusTone;
};

function statusMeta(
  status: NonNullable<PortalRechargeModel["activeOrder"]>["status"],
  zh: boolean,
  paidCoinUnits: number,
  paymentMethod?: string,
): RechargeStatusMeta {
  const labels: Record<
    NonNullable<PortalRechargeModel["activeOrder"]>["status"],
    RechargeStatusMeta
  > = {
    created: {
      title: zh ? "正在创建充值订单" : "Creating recharge order",
      description: zh ? "正在准备支付页面" : "Preparing the payment page",
      tone: "neutral",
    },
    entry_ready: {
      title: zh ? "等待付款" : "Waiting for payment",
      // Channel-isolated copy (Yi 2026-12-24): an Alipay order never
      // mentions WeChat and vice versa, even when the QR payload is
      // the aggregate landing URL. The payload is unchanged; only
      // the words follow the channel the user chose.
      description: paymentMethod === "alipay"
        ? zh ? "请使用支付宝扫描二维码完成支付" : "Scan the QR code with Alipay to pay"
        : paymentMethod === "wechat_pay"
          ? zh ? "请使用微信扫描二维码完成支付" : "Scan the QR code with WeChat to pay"
          : zh ? "即将跳转支付页面" : "You will be redirected to the payment page",
      tone: "neutral",
    },
    pending: {
      title: zh ? "支付确认中" : "Payment confirmation pending",
      description: zh ? "支付方正在处理，请勿重复支付" : "The payment provider is processing this payment. Do not pay again.",
      note: zh
        ? "系统正在自动确认，通常约 10 秒完成，最长约 2 分钟"
        : "We are confirming automatically. Usually about 10 seconds, at most 2 minutes.",
      tone: "pending",
    },
    payment_verified: {
      title: zh ? "支付已验证，正在入账" : "Payment verified; crediting Wallet",
      description: zh ? `${paidCoinUnits} Coins 正在写入钱包` : `${paidCoinUnits} Coins are being credited to the Wallet.`,
      note: zh ? "无需重复支付，到账后余额会自动刷新" : "No further payment action is needed; the Wallet updates automatically.",
      tone: "pending",
    },
    credited: {
      title: zh ? "充值已到账" : "Recharge credited",
      description: zh ? `${paidCoinUnits} paid Coins 已可用` : `${paidCoinUnits} paid Coins are available.`,
      tone: "success",
    },
    failed_no_charge: {
      title: zh ? "支付未完成，未扣款" : "Payment incomplete; no charge",
      description: zh ? "本次充值未完成，未产生扣款" : "This recharge did not complete and no charge was made.",
      tone: "attention",
    },
    reconciliation_required: {
      title: zh ? "需要人工核对" : "Support review required",
      description: zh ? "支付结果正在核对，暂不会重复入账" : "The payment result is being reviewed; no duplicate credit will be created.",
      tone: "attention",
    },
    expired: {
      title: zh ? "充值订单已过期" : "Recharge order expired",
      description: zh ? "该订单已结束，如需充值请重新创建订单" : "This order has ended. Create a new order to recharge.",
      tone: "neutral",
    },
  };
  return labels[status];
}

function statusIcon(tone: RechargeStatusTone) {
  if (tone === "pending") return Clock3;
  if (tone === "success") return CheckCircle2;
  if (tone === "attention") return AlertTriangle;
  return Circle;
}

// Ticks once a second inside this component only, so the countdown never
// re-renders the whole dialog (and never regenerates the QR code below).
function usePortalRechargeCountdown(deadlineMs: number | null) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (deadlineMs === null) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [deadlineMs]);
  if (deadlineMs === null) return null;
  return deadlineMs - nowMs;
}

// The waiting card owns the countdown. Its deadline is the earlier of the
// server order expiry and the payment-entry expiry — never a locally
// invented duration. When the countdown reaches zero the entry is shown
// as expired and the pay action disappears (canContinuePortalRechargeOrder
// already refuses it), but the order itself is NOT declared closed here:
// the settlement poll still confirms the server state, and closing the
// dialog never cancels the order.
function PortalRechargeWaitingCard({
  meta,
  order,
  zh,
}: {
  meta: RechargeStatusMeta;
  order: PortalRechargeOrder;
  zh: boolean;
}) {
  const deadlineMs = useMemo(() => {
    const orderExpiry = Date.parse(order.expiresAt);
    const actionExpiry = order.nextAction
      ? Date.parse(order.nextAction.expiresAt)
      : Number.POSITIVE_INFINITY;
    const deadline = Math.min(orderExpiry, actionExpiry);
    return Number.isFinite(deadline) ? deadline : null;
  }, [order.expiresAt, order.nextAction]);
  const remainingMs = usePortalRechargeCountdown(deadlineMs);
  const expired = remainingMs !== null && remainingMs <= 0;
  return (
    <div
      aria-label={meta.title}
      aria-live="polite"
      className="portal-recharge-status-card portal-recharge-status-card--waiting"
      role="status"
    >
      <div className="portal-recharge-status-card__icon" aria-hidden="true">
        <Clock3 />
      </div>
      <div className="portal-recharge-status-card__body">
        <h4>{meta.title}</h4>
        <p>{meta.description}</p>
        {expired ? (
          <p className="portal-recharge-status-card__note">
            {zh
              ? "支付入口已过期，正在确认订单状态，请勿重复支付。"
              : "The payment entry has expired. We are confirming the order status; do not pay again."}
          </p>
        ) : null}
      </div>
      {remainingMs !== null ? (
        <span className="portal-recharge-expiry" role="timer">
          <span>{zh ? "订单有效期" : "Order valid for"}</span>
          <strong>
            {expired
              ? zh ? "已过期" : "Expired"
              : formatPortalRechargeCountdown(remainingMs)}
          </strong>
        </span>
      ) : null}
    </div>
  );
}

// The scannable payload is the aggregate cashier URL when the
// backend issued one, otherwise the provider entry URL
// (XSD code_url), same as the legacy BWH flow encoded checkoutUrl
// into the QR. Render it directly in the dialog so paying never
// requires leaving for an external page first. Memoized and keyed only
// on the URL: parent re-renders (polls, countdown) must not regenerate
// the QR code. The white card and padding around the image are the
// QR quiet zone — never a gradient, transparency, blur or crop.
const PortalRechargeQr = memo(function PortalRechargeQr({ url, zh, alt, logoSrc, hasFallbackButton = true }: { url: string; zh: boolean; alt: string; logoSrc?: string | null; hasFallbackButton?: boolean }) {
  const [dataUri, setDataUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setDataUri(null);
    setFailed(false);
    import("qrcode")
      .then(({ default: QRCode }) => QRCode.toDataURL(url, {
        // H (~30% recovery) so the real brand badge centred on the
        // QR (Yi 2026-12-25) never costs scannability.
        errorCorrectionLevel: "H",
        margin: 2,
        width: 224,
      }))
      .then((uri) => { if (!cancelled) setDataUri(uri); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [url]);
  if (failed) {
    return (
      <p className="portal-recharge-checkout__qr-fallback" role="status">
        {hasFallbackButton
          ? zh ? "二维码加载失败，请使用下方按钮继续支付。" : "The QR code could not be loaded. Use the button below to continue."
          : zh ? "二维码加载失败，请勿重复创建订单或重复支付。" : "The QR code could not be loaded. Do not create another order or pay again."}
      </p>
    );
  }
  if (!dataUri) return null;
  return (
    <figure className="portal-recharge-checkout__qr">
      <img
        alt={alt}
        height={224}
        src={dataUri}
        width={224}
      />
      {logoSrc ? (
        <span className="portal-recharge-checkout__qr-logo" aria-hidden="true">
          <img alt="" src={logoSrc} />
        </span>
      ) : null}
    </figure>
  );
});

export function PortalRechargeDialog({
  locale,
  model,
  selectedOffer,
}: {
  locale: "zh" | "en";
  model: PortalRechargeModel;
  selectedOffer?: PortalRechargeOffer;
}) {
  const zh = locale === "zh";
  const order = model.activeOrder;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsRef = useRef<HTMLDivElement | null>(null);
  const detailsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const detailsPanelRef = useRef<HTMLDListElement | null>(null);
  // Which side of the trigger row the details panel floats on, and
  // how tall it may grow there. Recomputed on open and whenever the
  // viewport moves under it (resize/scroll), so it is never clipped
  // by the bottom of the screen (Yi 2026-12-25).
  const [detailsPlacement, setDetailsPlacement] =
    useState<PortalRechargeDetailsPlacement>("bottom");
  const [detailsMaxHeight, setDetailsMaxHeight] = useState<number | null>(null);
  const detailsPanelHeightRef = useRef(PORTAL_RECHARGE_DETAILS_ESTIMATED_HEIGHT_PX);
  const [copiedOrderRef, setCopiedOrderRef] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canPay = Boolean(order && canContinuePortalRechargeOrder(order));
  // A native weixin:// entry without an aggregate URL has no
  // browser target; the QR code is the whole payment path there.
  const canOpenPayment = Boolean(
    canPay && order && portalRechargePaymentTargetUrl(order) !== null,
  );
  const aggregateUrl = order?.nextAction?.aggregateUrl;
  const meta = order
    ? statusMeta(order.status, zh, order.expectedPaidCoinUnits, order.paymentMethod)
    : null;
  const Icon = meta ? statusIcon(meta.tone) : null;
  const delayed = model.error === "delayed";
  const pending = !delayed
    && (order?.status === "pending" || order?.status === "payment_verified");
  const isQrMethod = order?.paymentMethod === "alipay" || order?.paymentMethod === "wechat_pay";
  const isWaitingQr = Boolean(order && order.status === "entry_ready" && isQrMethod);
  const methodIcon = order ? portalRechargePaymentMethodIconAsset(order.paymentMethod) : null;
  const methodLabel = order ? portalRechargePaymentMethodLabel(order.paymentMethod, locale) : "";
  // 打开支付宝支付 / 打开微信支付 (the WeChat label already ends in 支付).
  const openMethodLabel = zh
    ? `打开${order?.paymentMethod === "alipay" ? "支付宝支付" : methodLabel}`
    : `Open ${methodLabel} to pay`;

  // Order details is a dropdown overlay (Yi 2026-12-25): it floats
  // over the dialog instead of stretching it, and closes like a
  // menu — outside click or Escape.
  useEffect(() => {
    if (!detailsOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (detailsRef.current && !detailsRef.current.contains(event.target as Node)) {
        setDetailsOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setDetailsOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [detailsOpen]);
  // Measure the trigger row against the viewport and pick the side
  // with room for the panel. scrollHeight is the full content
  // height even when the panel is height-capped, so a capped panel
  // still flips to the roomier side. Before the first real measure
  // (or in environments without layout) the estimate stands in.
  const measureDetailsPlacement = useCallback(() => {
    const trigger = detailsTriggerRef.current;
    if (!trigger) return;
    const panel = detailsPanelRef.current;
    if (panel) {
      const measured = Math.max(panel.scrollHeight, panel.offsetHeight);
      if (measured > 0) detailsPanelHeightRef.current = measured;
    }
    const rect = trigger.getBoundingClientRect();
    const { placement, availableHeight } = resolvePortalRechargeDetailsPlacement({
      triggerTop: rect.top,
      triggerBottom: rect.bottom,
      viewportHeight: window.innerHeight,
      panelHeight: detailsPanelHeightRef.current,
    });
    setDetailsPlacement((current) => (current === placement ? current : placement));
    const capped = Math.max(
      0,
      Math.min(PORTAL_RECHARGE_DETAILS_MAX_HEIGHT_PX, Math.floor(availableHeight)),
    );
    setDetailsMaxHeight((current) => (current === capped ? current : capped));
  }, []);
  // Correct the placement with the panel's real height before paint,
  // and keep it correct while the screen moves under the open panel:
  // resize and any scroll (capture catches the modal's own scroll
  // box) recompute instead of leaving a clipped panel behind.
  useLayoutEffect(() => {
    if (!detailsOpen) return;
    measureDetailsPlacement();
    window.addEventListener("resize", measureDetailsPlacement);
    window.addEventListener("scroll", measureDetailsPlacement, true);
    return () => {
      window.removeEventListener("resize", measureDetailsPlacement);
      window.removeEventListener("scroll", measureDetailsPlacement, true);
    };
  }, [detailsOpen, measureDetailsPlacement]);
  function toggleDetails() {
    if (!detailsOpen) {
      // Decide the side before the panel first paints, using the
      // last measured (or estimated) height; the layout effect
      // above then re-checks with the real height.
      measureDetailsPlacement();
    }
    setDetailsOpen((open) => !open);
  }
  useEffect(() => {
    setCopiedOrderRef(false);
  }, [order?.orderRef]);
  useEffect(() => () => {
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
  }, []);

  async function copyOrderRef() {
    if (!order) return;
    const ok = await copyText(order.orderRef);
    if (!ok) return;
    setCopiedOrderRef(true);
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedOrderRef(false), 2000);
  }

  return (
    <ModalFrame
      closeDisabled={model.busy}
      closeLabel={zh ? "关闭" : "Close"}
      onClose={model.closeDialog}
      panelClassName={order || (model.busy && selectedOffer)
        ? "portal-recharge-dialog portal-recharge-dialog--checkout" : "portal-recharge-dialog"}
      title={zh ? "充值 Coins" : "Recharge Coins"}
      titleId="portal-recharge-dialog-title"
    >
      {model.error ? (
        <div className="portal-recharge-state" role="alert">
          {model.error === "create_unknown"
            ? zh
              ? "充值订单结果尚未确认。请确认本次订单，不要重新创建或重复支付。"
              : "The recharge order result is not yet confirmed. Check this attempt; do not create another order or pay again."
            : model.error === "create_not_created"
              ? zh
                ? "本次充值订单未生成，未扣款。可直接重试，或换一种支付方式再充值。"
                : "This recharge order was not created and no charge was made. Retry, or choose another payment method."
            : model.error === "entry_expired"
              ? zh ? "支付入口已过期，请更新订单状态后再继续；未创建新的充值订单。"
                : "The payment entry has expired. Refresh the order status before continuing; no new order was created."
            : model.error === "unavailable"
              ? zh ? "Coins 充值暂不可用。" : "Coins recharge is unavailable."
              : model.error === "delayed"
                ? zh
                  ? "支付确认时间较长。可前往订单中心查看最新状态，请勿重复支付。"
                  : "Payment confirmation is taking longer than expected. Check Orders for the latest status. Do not pay again."
                : zh ? "充值请求失败，请安全重试。" : "Recharge request failed. Retry safely."}
        </div>
      ) : null}
      {model.unresolvedCreateOfferRef ? (
        <div className="portal-recharge-state">
          <button type="button" disabled={model.busy}
            aria-busy={model.busy ? "true" : undefined}
            onClick={() => void model.retryCreateOrder?.()}>
            {model.busy
              ? zh ? "正在确认本次订单…" : "Checking this attempt…"
              : zh ? "确认本次充值订单" : "Check this recharge attempt"}
          </button>
          <button type="button" disabled={model.busy}
            onClick={() => model.abandonCreateOrder?.()}>
            {zh ? "放弃本次，重新充值" : "Abandon this attempt and recharge again"}
          </button>
          <p>{zh
            ? "未付款可放弃本次并重新充值；放弃不会取消已经创建的订单。若已经付款，请勿放弃后重复支付，先确认本次订单或在订单中查看状态。"
            : "If you have not paid, you can abandon this attempt and recharge again; abandoning does not cancel an order already created. If you have already paid, do not pay again — check this attempt or view its status in Orders."}</p>
          <p>{zh ? "可关闭此窗口，稍后返回确认。关闭不会取消已经创建的订单。"
            : "You can close this window and return to check. Closing does not cancel an order already created."}</p>
        </div>
      ) : order && meta ? (
        <section className="portal-recharge-order portal-recharge-checkout" aria-label={zh ? "充值订单" : "Recharge order"}>
          <div className="portal-recharge-checkout__summary">
            <span className="portal-recharge-offer-label">{zh ? "本次支付金额" : "Amount due"}</span>
            <strong className="portal-recharge-checkout__amount">{formatPortalRechargeCheckoutAmount(order)}</strong>
            <span className="portal-recharge-checkout__capsule">
              <Coins aria-hidden="true" />
              {order.expectedBonusCoinUnits > 0
                ? zh
                  ? `充值 ${order.expectedPaidCoinUnits} + 赠送 ${order.expectedBonusCoinUnits} Coins`
                  : `Recharge ${order.expectedPaidCoinUnits} + ${order.expectedBonusCoinUnits} bonus Coins`
                : zh ? `充值 ${order.expectedPaidCoinUnits} Coins` : `Recharge ${order.expectedPaidCoinUnits} Coins`}
            </span>
          </div>
          {isWaitingQr ? (
            <PortalRechargeWaitingCard meta={meta} order={order} zh={zh} />
          ) : (
            <div
              aria-busy={model.busy || pending ? "true" : undefined}
              aria-label={meta.title}
              aria-live="polite"
              className={`portal-recharge-status-card portal-recharge-status-card--${meta.tone ?? "neutral"}`}
              role="status"
            >
              <div className="portal-recharge-status-card__icon" aria-hidden="true">
                {Icon ? <Icon /> : null}
              </div>
              <h4>{meta.title}</h4>
              <p>{meta.description}</p>
              {meta.note && !delayed ? (
                <p className="portal-recharge-status-card__note">
                  <LoaderCircle aria-hidden="true" className="portal-recharge-status-card__spinner" />
                  {meta.note}
                </p>
              ) : null}
            </div>
          )}
          {canPay && isQrMethod && order.nextAction ? (
            <div className="portal-recharge-checkout__qr-card">
              <div className="portal-recharge-checkout__qr-title">
                {methodIcon ? <img alt="" aria-hidden="true" src={portalAssetPath(methodIcon)} /> : null}
                <span>{order.paymentMethod === "wechat_pay"
                  ? zh ? "微信扫码支付" : "Scan with WeChat"
                  : zh ? "支付宝扫码支付" : "Scan with Alipay"}</span>
              </div>
              <PortalRechargeQr
                url={aggregateUrl ?? order.nextAction.url}
                zh={zh}
                logoSrc={methodIcon ? portalAssetPath(methodIcon) : null}
                hasFallbackButton={canOpenPayment}
                alt={order.paymentMethod === "wechat_pay"
                  ? zh ? "微信收款码" : "WeChat payment QR code"
                  : zh ? "支付宝收款码" : "Alipay payment QR code"}
              />
              <p className="portal-recharge-checkout__qr-hint">
                {order.paymentMethod === "wechat_pay"
                  ? zh ? "打开微信，使用「扫一扫」完成付款" : "Open WeChat and scan to complete payment"
                  : zh ? "打开支付宝，使用「扫一扫」完成付款" : "Open Alipay and scan to complete payment"}
              </p>
            </div>
          ) : null}
          {canOpenPayment ? (
            <button type="button" disabled={model.busy} aria-busy={model.busy ? "true" : undefined}
              aria-label={isQrMethod
                ? zh ? `${openMethodLabel}，继续本次充值` : `${openMethodLabel}, continue this recharge`
                : zh ? "继续支付" : "Continue payment"}
              className={isQrMethod
                ? `portal-recharge-pay-button portal-recharge-pay-button--${order.paymentMethod} portal-recharge-checkout__pay`
                : "portal-recharge-pay-button portal-recharge-checkout__pay"}
              onClick={() => model.continueOrderPayment(order)}>
              {isQrMethod && methodIcon ? (
                <span className="portal-recharge-pay-button__logo" aria-hidden="true">
                  <img alt="" src={portalAssetPath(methodIcon)} />
                </span>
              ) : null}
              <span className="portal-recharge-pay-button__label">
                {isQrMethod
                  ? openMethodLabel
                  : zh ? "继续支付" : "Continue payment"}
              </span>
              {isQrMethod ? <span aria-hidden="true" className="portal-recharge-pay-button__spacer" /> : null}
            </button>
          ) : null}
          {order.status === "credited" ? (
            <button type="button"
              className="portal-recharge-pay-button portal-recharge-pay-button--primary portal-recharge-checkout__pay"
              onClick={model.closeDialog}>
              {zh ? "完成" : "Done"}
            </button>
          ) : null}
          {!canPay && (order.status === "expired"
            || order.status === "failed_no_charge"
            || order.status === "entry_ready") ? (
            // Historical unpaid order with no live payment entry
            // (entry URLs are transient and never stored): never
            // wedge the dialog on it; offer a fresh recharge.
            <button type="button" disabled={model.busy}
              className="portal-recharge-pay-button portal-recharge-pay-button--primary portal-recharge-checkout__pay"
              onClick={model.openDialog}>
              {zh ? "重新充值" : "Start a new recharge"}
            </button>
          ) : null}
          <div className="portal-recharge-checkout__order-details" data-placement={detailsPlacement} ref={detailsRef}>
            <button aria-controls="portal-recharge-order-details" aria-expanded={detailsOpen} ref={detailsTriggerRef} type="button"
              onClick={toggleDetails}>
              <span>{zh ? "订单详情" : "Order details"}</span>
              <ChevronDown aria-hidden="true" className={detailsOpen
                ? detailsPlacement === "top"
                  ? "portal-recharge-checkout__chevron--open-top"
                  : "portal-recharge-checkout__chevron--open"
                : undefined} />
            </button>
            {detailsOpen ? (
              <dl data-placement={detailsPlacement} id="portal-recharge-order-details" ref={detailsPanelRef}
                style={detailsMaxHeight !== null ? { maxHeight: detailsMaxHeight } : undefined}>
                <div>
                  <dt>{zh ? "订单号" : "Order number"}</dt>
                  <dd>
                    <span>{order.orderRef}</span>
                    <button className="portal-recharge-checkout__copy-button" type="button" onClick={() => void copyOrderRef()}>
                      {copiedOrderRef ? zh ? "已复制" : "Copied" : zh ? "复制" : "Copy"}
                    </button>
                  </dd>
                </div>
                <div><dt>{zh ? "支付金额" : "Amount"}</dt><dd>{formatPortalRechargeCheckoutAmount(order)}</dd></div>
                <div><dt>{zh ? "充值 Coins" : "Coins"}</dt><dd>{order.expectedPaidCoinUnits} Coins</dd></div>
                {order.expectedBonusCoinUnits > 0 ? (
                  <div><dt>{zh ? "赠送 Coins" : "Bonus Coins"}</dt><dd>{order.expectedBonusCoinUnits} Coins</dd></div>
                ) : null}
                <div><dt>{zh ? "支付方式" : "Payment method"}</dt><dd>{portalRechargePaymentMethodLabel(order.paymentMethod, locale)}</dd></div>
                <div><dt>{zh ? "创建时间" : "Created"}</dt><dd>{formatPortalRechargeDateTime(order.createdAt, locale)}</dd></div>
                <div><dt>{zh ? "订单有效期" : "Valid until"}</dt><dd>{formatPortalRechargeDateTime(order.expiresAt, locale)}</dd></div>
                <div><dt>{zh ? "订单状态" : "Status"}</dt><dd>{meta.title}</dd></div>
              </dl>
            ) : null}
          </div>
          <p className="portal-recharge-checkout__assurance">
            <ShieldCheck aria-hidden="true" />
            <span>{zh ? "支付安全保障" : "Secure payment"}</span>
            <span aria-hidden="true">|</span>
            <span>{zh ? "实际支付结果及 Coins 到账状态以系统为准" : "The actual payment result and Coins credit status follow the system record"}</span>
          </p>
        </section>
      ) : model.busy && selectedOffer ? (
        <section className="portal-recharge-order portal-recharge-checkout portal-recharge-checkout--loading" aria-label={zh ? "充值摘要" : "Recharge summary"}>
          <div className="portal-recharge-checkout__summary">
            <span className="portal-recharge-offer-label">{zh ? "本次支付金额" : "Amount due"}</span>
            <strong className="portal-recharge-checkout__amount">{formatPortalRechargeCheckoutAmount(selectedOffer)}</strong>
            <span className="portal-recharge-checkout__capsule">
              <Coins aria-hidden="true" />
              {selectedOffer.bonusCoinUnits > 0
                ? zh
                  ? `充值 ${selectedOffer.paidCoinUnits} + 赠送 ${selectedOffer.bonusCoinUnits} Coins`
                  : `Recharge ${selectedOffer.paidCoinUnits} + ${selectedOffer.bonusCoinUnits} bonus Coins`
                : zh ? `充值 ${selectedOffer.paidCoinUnits} Coins` : `Recharge ${selectedOffer.paidCoinUnits} Coins`}
            </span>
          </div>
          <div className="portal-recharge-loading" role="status" aria-live="polite">
            <span className="portal-recharge-loading__dots" aria-hidden="true"><i /><i /><i /></span>
            <p className="portal-recharge-loading__text">{zh ? "正在创建充值订单…" : "Creating recharge order…"}</p>
            <p className="portal-recharge-loading__hint">{zh ? "请稍候，支付二维码即将生成" : "Please wait, your payment QR code is on its way"}</p>
          </div>
        </section>
      ) : (
        <PortalRechargeOffers locale={locale} model={model} />
      )}
    </ModalFrame>
  );
}
