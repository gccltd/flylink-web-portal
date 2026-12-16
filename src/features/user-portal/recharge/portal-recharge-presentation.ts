import type {
  PortalRechargeOffer,
  PortalRechargeOrder,
  PortalRechargePaymentMethod,
} from "./portal-recharge-client";

type PortalRechargeAmount = Pick<
  PortalRechargeOffer | PortalRechargeOrder,
  "amountMinor" | "currency" | "currencyExponent"
>;

export function formatPortalRechargeAmount({
  amountMinor,
  currency,
  currencyExponent,
}: PortalRechargeAmount) {
  const digits = String(amountMinor).padStart(currencyExponent + 1, "0");
  if (currencyExponent === 0) return `${currency} ${digits}`;
  const integer = digits.slice(0, -currencyExponent);
  const fraction = digits.slice(-currencyExponent);
  return `${currency} ${integer}.${fraction}`;
}

// The cashier modal shows the amount the way the concept does: a bare
// currency symbol, no currency code. Only CNY has a concept-approved
// symbol here; anything else keeps the unambiguous code format above.
export function formatPortalRechargeCheckoutAmount({
  amountMinor,
  currency,
  currencyExponent,
}: PortalRechargeAmount) {
  if (currency !== "CNY") {
    return formatPortalRechargeAmount({ amountMinor, currency, currencyExponent });
  }
  const digits = String(amountMinor).padStart(currencyExponent + 1, "0");
  if (currencyExponent === 0) return `¥${digits}`;
  const integer = digits.slice(0, -currencyExponent);
  const fraction = digits.slice(-currencyExponent);
  return `¥${integer}.${fraction}`;
}

// Countdown text for the server-issued expiry deadline. Never invents a
// duration: callers pass the remaining milliseconds derived from the
// order's own expiresAt / nextAction.expiresAt.
export function formatPortalRechargeCountdown(remainingMs: number | null): string | null {
  if (remainingMs === null) return null;
  if (remainingMs <= 0) return "00:00";
  const totalSeconds = Math.floor(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return `${hours}:${String(minutes % 60).padStart(2, "0")}:${seconds}`;
  }
  return `${String(minutes).padStart(2, "0")}:${seconds}`;
}

export function formatPortalRechargeDateTime(value: string, locale: "zh" | "en") {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale === "zh" ? "zh-CN" : "en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function portalRechargePaymentMethodIconAsset(
  method: PortalRechargePaymentMethod,
): string | null {
  if (method === "alipay") return "payment-alipay-icon.png";
  if (method === "wechat_pay") return "payment-wechat-pay-icon.svg";
  return null;
}

/*
 * The method a create actually uses for one offer: the user's
 * switch selection when the offer offers it, otherwise Alipay when
 * offered (the historical default), otherwise the offer's first
 * method. An offer with no declared methods (v1 projection) yields
 * undefined so the create body stays in its legacy shape.
 */
export function resolvePortalRechargePaymentMethod(
  offer: Pick<PortalRechargeOffer, "paymentMethods"> | null | undefined,
  selected: PortalRechargePaymentMethod | null | undefined,
): PortalRechargePaymentMethod | undefined {
  const methods = offer?.paymentMethods ?? [];
  if (methods.length === 0) return undefined;
  if (selected && methods.includes(selected)) return selected;
  if (methods.includes("alipay")) return "alipay";
  return methods[0];
}

export function portalRechargePaymentMethodLabel(
  method: PortalRechargePaymentMethod,
  locale: "zh" | "en",
) {
  const labels: Record<PortalRechargePaymentMethod, { zh: string; en: string }> = {
    alipay: { zh: "支付宝", en: "Alipay" },
    wechat_pay: { zh: "微信支付", en: "WeChat Pay" },
    paypal: { zh: "PayPal", en: "PayPal" },
  };
  return labels[method][locale];
}
