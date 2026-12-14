import type {
  ChatModelAdapter,
  ChatModelRunResult,
  ThreadMessage,
} from "@assistant-ui/react";
import type { PortalAssistantMessageInput } from "../support-client";
import type {
  AssistantRespondFn,
  AssistantTicketPreview,
  AssistantToolStatus,
} from "./types";

// Custom assistant-ui ChatModelAdapter (2026-12-14): streams from the
// FlyLink BFF SSE endpoint (Browser -> Vercel BFF -> Relay -> Worker).
// The frontend never calls a model API directly and holds no model
// key. History sent upstream is user/assistant text turns only,
// bounded like the Worker contract.

const MAX_HISTORY_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 2000;

export function toAssistantHistory(
  messages: readonly ThreadMessage[],
): PortalAssistantMessageInput[] {
  const history: PortalAssistantMessageInput[] = [];
  for (const message of messages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    const text = message.content
      .filter((part) => part.type === "text")
      .map((part) => (part as { text: string }).text)
      .join("")
      .trim();
    if (!text) continue;
    history.push({
      role: message.role,
      text: [...text].slice(0, MAX_MESSAGE_CHARS).join(""),
    });
  }
  return history.slice(-MAX_HISTORY_MESSAGES);
}

type SseEvent = { event: string; data: Record<string, unknown> };

export async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<SseEvent, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf("\n\n");
      while (index >= 0) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const event = /^event: (.+)$/m.exec(block)?.[1]?.trim();
        const dataLine = /^data: (.+)$/m.exec(block)?.[1];
        if (event && dataLine) {
          try {
            const data = JSON.parse(dataLine) as Record<string, unknown>;
            yield { event, data };
          } catch { /* ignore malformed event */ }
        }
        index = buffer.indexOf("\n\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function parseTicketPreview(value: unknown): AssistantTicketPreview | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const categories = ["subscription", "client_import", "account_security", "other"];
  const platforms = ["windows", "macos", "android", "ios", "other"];
  const urgencies = ["general", "urgent", "critical"];
  if (!categories.includes(record.category as string)
      || typeof record.title !== "string"
      || typeof record.message !== "string"
      || (record.platform !== null && !platforms.includes(record.platform as string))
      || !urgencies.includes(record.urgency as string)
      || (record.relatedOrderId !== null && typeof record.relatedOrderId !== "string")
      || (record.relatedOrderKind !== null
        && record.relatedOrderKind !== "commerce"
        && record.relatedOrderKind !== "recharge")) {
    return null;
  }
  return record as unknown as AssistantTicketPreview;
}

export type AssistantAdapterHandlers = {
  onTicketPreview?: (preview: AssistantTicketPreview) => void;
  onToolStatus?: (status: AssistantToolStatus) => void;
  /** Localized copy for a failed/unavailable assistant reply. */
  failureText: string;
  notEnabledText: string;
};

export function createAssistantAdapter(
  respond: AssistantRespondFn,
  handlers: AssistantAdapterHandlers,
): ChatModelAdapter {
  return {
    async *run({ messages, abortSignal }): AsyncGenerator<ChatModelRunResult, void> {
      const history = toAssistantHistory(messages);
      let text = "";
      const emit = (): ChatModelRunResult => ({
        content: [{ type: "text", text }],
      });
      let response: Response;
      try {
        response = await respond({ messages: history, signal: abortSignal });
      } catch {
        if (abortSignal.aborted) return;
        text = handlers.failureText;
        yield emit();
        return;
      }
      if (!response.ok || !response.body) {
        // 503 = assistant switch off / no model configured yet: say
        // so plainly and point at the ticket fallback, never fake a
        // model answer.
        text = response.status === 503
          ? handlers.notEnabledText
          : handlers.failureText;
        yield emit();
        return;
      }
      try {
        for await (const { event, data } of parseSseStream(response.body)) {
          if (abortSignal.aborted) return;
          if (event === "delta" && typeof data.text === "string") {
            text += data.text;
            yield emit();
          } else if (event === "tool"
              && typeof data.name === "string"
              && (data.status === "running" || data.status === "done" || data.status === "error")) {
            handlers.onToolStatus?.({
              name: data.name,
              status: data.status,
            });
          } else if (event === "ticket_preview") {
            const preview = parseTicketPreview(data.preview);
            if (preview) handlers.onTicketPreview?.(preview);
          } else if (event === "error") {
            if (!text) text = handlers.failureText;
            yield emit();
            return;
          } else if (event === "done") {
            if (!text) text = handlers.failureText;
            yield emit();
            return;
          }
        }
      } catch {
        if (abortSignal.aborted) return;
        if (!text) text = handlers.failureText;
        yield emit();
        return;
      }
      // Stream ended without done/error (truncated): keep partial
      // text if any, otherwise surface the failure copy.
      if (!text) text = handlers.failureText;
      yield emit();
    },
  };
}
