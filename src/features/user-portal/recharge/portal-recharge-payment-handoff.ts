import type {
  PortalRechargeNextAction,
  PortalRechargeOrder,
} from "./portal-recharge-client";
import { stagePortalRechargeReturn } from "./portal-recharge-return";

export type PortalRechargePaymentRedirectResult = "not_applicable" | "blocked" | "expired" | "redirected";

type ReadyRechargeOrder = PortalRechargeOrder & {
  status: "entry_ready";
  nextAction: PortalRechargeNextAction;
};

function hasPaymentAction(order: PortalRechargeOrder): order is ReadyRechargeOrder {
  return order.status === "entry_ready" && order.nextAction?.type === "redirect";
}

function paymentDeadlineState(order: ReadyRechargeOrder, now: number) {
  const orderExpiry = Date.parse(order.expiresAt);
  const actionExpiry = Date.parse(order.nextAction.expiresAt);
  if (![now, orderExpiry, actionExpiry].every(Number.isFinite)) return "blocked";
  return orderExpiry > now && actionExpiry > now ? "ready" : "expired";
}

/*
 * Where the explicit "open payment" button goes. WeChat cannot open
 * the provider entry URL directly from a desktop browser, so it
 * goes through the aggregate cashier pinned to the WeChat channel
 * (?m=wechat_pay; the aggregate page also routes by UA and creates
 * the sibling-channel order when scanned by the other app). Every
 * other method — and WeChat orders issued before the aggregate
 * rollout — keep the provider entry URL. A native weixin:// entry
 * with no aggregate URL is a QR payload only: navigating a desktop
 * browser to it is a dead end, so there is no button target and
 * the dialog shows the scannable QR code alone.
 */
export function portalRechargePaymentTargetUrl(
  order: PortalRechargeOrder,
): string | null {
  if (!hasPaymentAction(order)) return null;
  const { url, aggregateUrl } = order.nextAction;
  if (order.paymentMethod !== "wechat_pay" || !aggregateUrl) {
    return /^weixin:/iu.test(url) ? null : url;
  }
  try {
    const target = new URL(aggregateUrl);
    target.searchParams.set("m", "wechat_pay");
    return target.toString();
  } catch {
    return /^weixin:/iu.test(url) ? null : url;
  }
}

export function canContinuePortalRechargeOrder(
  order: PortalRechargeOrder,
  now = Date.now(),
): order is ReadyRechargeOrder {
  return hasPaymentAction(order) && paymentDeadlineState(order, now) === "ready";
}

export function createPortalRechargeIdempotencyKey(kind: "create" | "capture") {
  const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}_${Math.random().toString(16).slice(2)}`;
  return `portal_${kind}_${random}`;
}

export function handoffPortalRechargeOrderToPayment(
  order: PortalRechargeOrder,
  paymentRedirect: (url: string) => void,
): PortalRechargePaymentRedirectResult {
  if (!hasPaymentAction(order)) return "not_applicable";
  // The rendered button may predate the deadline; check again at the action boundary.
  const deadlineState = paymentDeadlineState(order, Date.now());
  if (deadlineState !== "ready") return deadlineState;
  const targetUrl = portalRechargePaymentTargetUrl(order);
  if (targetUrl === null) return "not_applicable";
  const staged = stagePortalRechargeReturn({
    version: 1,
    orderRef: order.orderRef,
    captureIdempotencyKey: createPortalRechargeIdempotencyKey("capture"),
  });
  if (!staged) return "blocked";
  try {
    paymentRedirect(targetUrl);
  } catch {
    return "blocked";
  }
  return "redirected";
}
