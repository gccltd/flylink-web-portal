import { useMemo, useState } from "react";
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
} from "@assistant-ui/react";
import { createAssistantAdapter } from "./adapter";
import { AssistantThread } from "./thread";
import type {
  AssistantRespondFn,
  AssistantTicketPreview,
  AssistantToolStatus,
} from "./types";

// assistant-ui runtime wiring (2026-12-14): AssistantRuntimeProvider
// + useLocalRuntime + custom ChatModelAdapter against the FlyLink
// BFF. No assistant-cloud, no Vercel AI SDK, no model key in browser.
// Session state is in-memory only (no D1 chat table in phase 1).
export type SupportAssistantChatProps = {
  locale: "zh" | "en";
  respond: AssistantRespondFn;
  preview: AssistantTicketPreview | null;
  onTicketPreview: (preview: AssistantTicketPreview) => void;
  previewBusy: boolean;
  previewError: string | null;
  onConfirmPreview: () => void;
  onDismissPreview: () => void;
  onOpenTicketFlow: () => void;
};

export function SupportAssistantChat({
  locale,
  respond,
  preview,
  onTicketPreview,
  previewBusy,
  previewError,
  onConfirmPreview,
  onDismissPreview,
  onOpenTicketFlow,
}: SupportAssistantChatProps) {
  const zh = locale === "zh";
  const [toolStatus, setToolStatus] = useState<AssistantToolStatus | null>(null);
  const adapter = useMemo(
    () => createAssistantAdapter(respond, {
      onTicketPreview,
      onToolStatus: setToolStatus,
      failureText: zh
        ? "智能客服暂时无法回复，请稍后再试，或点下方「直接提交工单」。"
        : "The assistant could not reply. Try again later, or submit a ticket below.",
      notEnabledText: zh
        ? "智能客服尚未启用。你可以先查看「常见问题」，或点下方「直接提交工单」，客服回复会显示在「我的工单」里。"
        : "The AI assistant is not enabled yet. Check the FAQ, or submit a ticket below — replies appear under My tickets.",
    }),
    [respond, onTicketPreview, zh],
  );
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <AssistantThread
        locale={locale}
        onPickSuggestion={(text) => runtime.thread.append(text)}
        toolStatus={toolStatus}
        preview={preview}
        previewBusy={previewBusy}
        previewError={previewError}
        onConfirmPreview={onConfirmPreview}
        onDismissPreview={onDismissPreview}
        onOpenTicketFlow={onOpenTicketFlow}
      />
    </AssistantRuntimeProvider>
  );
}
