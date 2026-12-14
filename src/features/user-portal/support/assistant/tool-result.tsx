import { LoaderCircle, Wrench } from "lucide-react";
import type { AssistantToolStatus } from "./types";

// Read-only tool activity indicator. Tool results themselves are
// summarized by the assistant text; raw account data is not rendered
// as a separate dump in the chat.
const TOOL_LABELS: Record<string, { zh: string; en: string }> = {
  faq_search: { zh: "查询常见问题", en: "Searching FAQ" },
  get_my_orders: { zh: "查询我的订单", en: "Checking your orders" },
  get_my_wallet: { zh: "查询钱包余额", en: "Checking wallet balance" },
  get_my_wallet_ledger: { zh: "查询账变记录", en: "Checking wallet ledger" },
  get_my_tickets: { zh: "查询我的工单", en: "Checking your tickets" },
  get_my_ticket_detail: { zh: "查询工单详情", en: "Checking ticket detail" },
  get_my_entitlements: { zh: "查询套餐权益", en: "Checking plan entitlements" },
  get_my_usage: { zh: "查询流量用量", en: "Checking traffic usage" },
  get_plan_catalog: { zh: "查询套餐价格", en: "Checking plan prices" },
  prepare_ticket_preview: { zh: "整理工单预览", en: "Preparing ticket preview" },
};

export function AssistantToolResult({
  locale,
  status,
}: {
  locale: "zh" | "en";
  status: AssistantToolStatus;
}) {
  const label = TOOL_LABELS[status.name]?.[locale] ?? status.name;
  return (
    <p className="portal-assistant-tool" role="status">
      {status.status === "running"
        ? <LoaderCircle aria-hidden="true" className="portal-support-spin" />
        : <Wrench aria-hidden="true" />}
      <span>{label}{status.status === "running" ? "…" : ""}</span>
    </p>
  );
}
