import { ASSISTANT_SUGGESTIONS } from "./types";

// Welcome + four quick questions. Users can also just type in
// natural language; no ticket-type selection is forced first.
export function AssistantSuggestions({
  locale,
  onPick,
}: {
  locale: "zh" | "en";
  onPick: (text: string) => void;
}) {
  const zh = locale === "zh";
  return (
    <div className="portal-assistant-welcome">
      <p className="portal-assistant-welcome__text">
        {zh
          ? "你好，我是FlinkVPN智能客服。可以直接描述你的问题，我会查询常见问题、你的订单、余额和工单来帮你；需要人工处理时，我会先整理好工单内容请你确认。请勿发送密码、验证码或订阅原始链接。"
          : "Hi, I'm the FlinkVPN AI support assistant. Describe your issue and I'll check the FAQ, your orders, balance and tickets. If a human is needed, I'll prepare a ticket for your confirmation first. Never send passwords, codes or raw subscription links."}
      </p>
      <div
        className="portal-support-chips"
        role="group"
        aria-label={zh ? "快捷问题" : "Quick questions"}
      >
        {ASSISTANT_SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion.id}
            type="button"
            className="portal-support-chip"
            onClick={() => onPick(zh ? suggestion.zh : suggestion.en)}
          >
            {zh ? suggestion.zh : suggestion.en}
          </button>
        ))}
      </div>
    </div>
  );
}
