import {
  ActionBarPrimitive,
  MessagePrimitive,
  type TextMessagePartProps,
} from "@assistant-ui/react";
import { Copy, RefreshCw } from "lucide-react";
import { AssistantMarkdown } from "./markdown";

// Assistant message left (white/grey bubble, Markdown), user message
// right (brand blue, white text) — same visual language as the
// existing guided drawer chat.

function AssistantText({ text }: TextMessagePartProps) {
  return <AssistantMarkdown text={text} />;
}

function UserText({ text }: TextMessagePartProps) {
  return <p>{text}</p>;
}

export function AssistantUserMessage() {
  return (
    <MessagePrimitive.Root className="portal-assistant-msg portal-assistant-msg--user">
      <div className="portal-assistant-msg__bubble">
        <MessagePrimitive.Parts components={{ Text: UserText }} />
      </div>
    </MessagePrimitive.Root>
  );
}

export function AssistantAssistantMessage({ locale }: { locale: "zh" | "en" }) {
  const zh = locale === "zh";
  return (
    <MessagePrimitive.Root className="portal-assistant-msg portal-assistant-msg--assistant">
      <div className="portal-assistant-msg__bubble">
        <MessagePrimitive.Parts components={{ Text: AssistantText }} />
        <MessagePrimitive.Error>
          <p className="portal-assistant-msg__error" role="alert">
            {zh ? "回复失败，请重新生成或稍后再试。" : "Reply failed. Regenerate or try again later."}
          </p>
        </MessagePrimitive.Error>
      </div>
      <ActionBarPrimitive.Root
        className="portal-assistant-msg__actions"
        hideWhenRunning
        autohide="not-last"
      >
        <ActionBarPrimitive.Copy
          className="portal-assistant-msg__action"
          aria-label={zh ? "复制回复" : "Copy reply"}
          title={zh ? "复制" : "Copy"}
        >
          <Copy aria-hidden="true" />
        </ActionBarPrimitive.Copy>
        <ActionBarPrimitive.Reload
          className="portal-assistant-msg__action"
          aria-label={zh ? "重新生成" : "Regenerate"}
          title={zh ? "重新生成" : "Regenerate"}
        >
          <RefreshCw aria-hidden="true" />
        </ActionBarPrimitive.Reload>
      </ActionBarPrimitive.Root>
    </MessagePrimitive.Root>
  );
}
