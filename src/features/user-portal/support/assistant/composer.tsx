import { ComposerPrimitive, ThreadPrimitive } from "@assistant-ui/react";
import { Paperclip, Send, Square } from "lucide-react";

// Composer: multi-line auto-growing input, Enter sends,
// Shift+Enter inserts a newline (assistant-ui ComposerPrimitive
// defaults), stop button while generating, attachments stay disabled
// with the existing "coming soon" label. Single focus border on the
// capsule row (CSS :focus-within), matching the guided drawer.
export function AssistantComposer({ locale }: { locale: "zh" | "en" }) {
  const zh = locale === "zh";
  return (
    <ComposerPrimitive.Root className="portal-support-capsule portal-assistant-composer">
      <div className="portal-support-capsule__row">
        <button
          type="button"
          className="portal-support-capsule__attach"
          disabled
          aria-disabled="true"
          aria-label={zh ? "附件上传即将支持" : "Attachments coming soon"}
          title={zh ? "附件上传即将支持" : "Attachments coming soon"}
        >
          <Paperclip aria-hidden="true" />
        </button>
        <label className="sr-only" htmlFor="portal-assistant-composer-input">
          {zh ? "输入消息" : "Type a message"}
        </label>
        <ComposerPrimitive.Input
          id="portal-assistant-composer-input"
          className="portal-assistant-composer__input"
          rows={1}
          autoFocus={false}
          placeholder={zh
            ? "直接描述你的问题，例如：付款后余额未到账…"
            : "Describe your issue, e.g. paid but balance missing…"}
          aria-label={zh ? "输入消息" : "Type a message"}
        />
        <ThreadPrimitive.If running={false}>
          <ComposerPrimitive.Send
            className="portal-support-capsule__send"
            aria-label={zh ? "发送" : "Send"}
          >
            <Send aria-hidden="true" />
          </ComposerPrimitive.Send>
        </ThreadPrimitive.If>
        <ThreadPrimitive.If running>
          <ComposerPrimitive.Cancel
            className="portal-support-capsule__send portal-assistant-composer__stop"
            aria-label={zh ? "停止生成" : "Stop generating"}
            title={zh ? "停止生成" : "Stop generating"}
          >
            <Square aria-hidden="true" />
          </ComposerPrimitive.Cancel>
        </ThreadPrimitive.If>
      </div>
      <small className="portal-support-capsule__hint">
        {zh
          ? "附件上传即将支持 · 请勿发送密码、验证码或订阅原始链接"
          : "Attachments coming soon · Never send passwords, codes or raw subscription links"}
      </small>
    </ComposerPrimitive.Root>
  );
}
