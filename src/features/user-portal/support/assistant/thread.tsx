import type { ReactNode } from "react";
import { ThreadPrimitive } from "@assistant-ui/react";
import { Send } from "lucide-react";
import {
  supportCategoryLabel,
  supportPlatformLabel,
  supportUrgencyLabel,
} from "../support-labels";
import { AssistantComposer } from "./composer";
import { AssistantAssistantMessage, AssistantUserMessage } from "./message";
import { AssistantSuggestions } from "./suggestions";
import { AssistantToolResult } from "./tool-result";
import type { AssistantTicketPreview, AssistantToolStatus } from "./types";

export type AssistantThreadProps = {
  locale: "zh" | "en";
  onPickSuggestion: (text: string) => void;
  toolStatus: AssistantToolStatus | null;
  preview: AssistantTicketPreview | null;
  previewBusy: boolean;
  previewError: string | null;
  onConfirmPreview: () => void;
  onDismissPreview: () => void;
  /** Guided ticket-collection fallback entry. */
  onOpenTicketFlow: () => void;
  footer?: ReactNode;
};

export function AssistantThread({
  locale,
  onPickSuggestion,
  toolStatus,
  preview,
  previewBusy,
  previewError,
  onConfirmPreview,
  onDismissPreview,
  onOpenTicketFlow,
}: AssistantThreadProps) {
  const zh = locale === "zh";
  return (
    <ThreadPrimitive.Root className="portal-assistant-thread">
      <ThreadPrimitive.Viewport className="portal-assistant-thread__viewport">
        <ThreadPrimitive.Empty>
          <AssistantSuggestions locale={locale} onPick={onPickSuggestion} />
        </ThreadPrimitive.Empty>
        <div className="portal-assistant-thread__messages" aria-live="polite">
          <ThreadPrimitive.Messages>
            {({ message }) => (message.role === "user"
              ? <AssistantUserMessage />
              : <AssistantAssistantMessage locale={locale} />)}
          </ThreadPrimitive.Messages>
        </div>
        {toolStatus && toolStatus.status === "running" ? (
          <AssistantToolResult locale={locale} status={toolStatus} />
        ) : null}
        {preview ? (
          <section
            className="portal-support-summary portal-assistant-preview"
            aria-label={zh ? "工单内容确认" : "Ticket preview"}
          >
            <p className="portal-assistant-preview__title">
              {zh
                ? "已为你整理好工单，确认后才会提交："
                : "Ticket prepared — it is only submitted after you confirm:"}
            </p>
            <dl>
              <div className="portal-support-summary__row">
                <dt>{zh ? "问题类型" : "Type"}</dt>
                <dd>{supportCategoryLabel(preview.category, zh)}</dd>
              </div>
              <div className="portal-support-summary__row">
                <dt>{zh ? "问题标题" : "Title"}</dt>
                <dd>{preview.title}</dd>
              </div>
              <div className="portal-support-summary__row">
                <dt>{zh ? "问题描述" : "Description"}</dt>
                <dd>{preview.message}</dd>
              </div>
              {preview.platform ? (
                <div className="portal-support-summary__row">
                  <dt>{zh ? "客户端平台" : "Platform"}</dt>
                  <dd>{supportPlatformLabel(preview.platform, zh)}</dd>
                </div>
              ) : null}
              <div className="portal-support-summary__row">
                <dt>{zh ? "紧急程度" : "Urgency"}</dt>
                <dd>{supportUrgencyLabel(preview.urgency, zh)}</dd>
              </div>
              {preview.relatedOrderId ? (
                <div className="portal-support-summary__row">
                  <dt>{zh ? "关联订单" : "Related order"}</dt>
                  <dd>{preview.relatedOrderId}</dd>
                </div>
              ) : null}
            </dl>
            {previewError ? (
              <p className="portal-ticket-notice portal-ticket-notice--error" role="alert">
                {previewError}
              </p>
            ) : null}
            <div className="portal-assistant-preview__actions">
              <button
                type="button"
                className="portal-ticket-btn portal-ticket-btn--primary"
                disabled={previewBusy}
                onClick={onConfirmPreview}
              >
                <Send aria-hidden="true" />
                {previewBusy
                  ? (zh ? "提交中…" : "Submitting…")
                  : (zh ? "确认提交工单" : "Confirm and submit")}
              </button>
              <button
                type="button"
                className="portal-support-chip portal-support-chip--ghost"
                disabled={previewBusy}
                onClick={onDismissPreview}
              >
                {zh ? "先不提交" : "Not now"}
              </button>
            </div>
          </section>
        ) : null}
        <p className="portal-assistant-thread__fallback">
          <button
            type="button"
            className="portal-support-link-btn"
            onClick={onOpenTicketFlow}
          >
            {zh ? "直接提交工单（分步填写）" : "Submit a ticket directly (step by step)"}
          </button>
        </p>
      </ThreadPrimitive.Viewport>
      <AssistantComposer locale={locale} />
    </ThreadPrimitive.Root>
  );
}
