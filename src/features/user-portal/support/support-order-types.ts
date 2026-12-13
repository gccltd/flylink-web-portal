import type { PortalCoinCommerceClient } from "../commerce";
import type { PortalRechargeClient } from "../recharge";
import type { PortalSupportRelatedOrderKind } from "./support-client";

// Shared related-order types + status labels (picker, panel, orders).

export type SupportRelatedOrderSelection = {
  id: string;
  kind: PortalSupportRelatedOrderKind;
  /** Compact display label, e.g. offer title or 充值订单. */
  label: string;
  status: string;
  amountLabel: string;
  createdAt: string;
};

export type SupportOrderClients = {
  commerceClient?: PortalCoinCommerceClient | null;
  rechargeClient?: PortalRechargeClient | null;
  sessionRef?: string | null;
};


export function supportRelatedOrderStatusLabel(
  kind: PortalSupportRelatedOrderKind,
  status: string,
  zh: boolean,
): string {
  if (kind === "commerce") {
    return {
      held: zh ? "待确认" : "Held",
      capture_pending: zh ? "确认中" : "Capturing",
      captured: zh ? "已完成" : "Completed",
      cancelled: zh ? "已取消" : "Cancelled",
      capture_failed: zh ? "扣款失败" : "Capture failed",
      reconciliation_required: zh ? "待核对" : "Needs review",
    }[status] ?? status;
  }
  return {
    created: zh ? "已创建" : "Created",
    entry_ready: zh ? "待付款" : "Awaiting payment",
    pending: zh ? "付款确认中" : "Confirming payment",
    payment_verified: zh ? "付款已确认" : "Payment verified",
    credited: zh ? "已到账" : "Credited",
    failed_no_charge: zh ? "未扣款失败" : "Failed, not charged",
    reconciliation_required: zh ? "待核对" : "Needs review",
    expired: zh ? "已过期" : "Expired",
  }[status] ?? status;
}

