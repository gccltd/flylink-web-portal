import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import {
  createAssistantAdapter,
  parseSseStream,
  toAssistantHistory,
} from "../features/user-portal/support/assistant/adapter";
import { AssistantMarkdown } from "../features/user-portal/support/assistant/markdown";
import { PortalSupportDrawer } from "../features/user-portal/support/portal-support-drawer";
import type {
  PortalSupportClient,
  PortalSupportTicket,
} from "../features/user-portal/support/support-client";

// jsdom has no ResizeObserver; assistant-ui viewport uses it.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;

afterEach(() => { cleanup(); vi.clearAllMocks(); });

function sseResponse(events: Array<[string, unknown]>): Response {
  const body = events
    .map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    .join("");
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

test("adapter history keeps user/assistant text only, bounded", () => {
  const history = toAssistantHistory([
    { role: "system", content: [{ type: "text", text: "secret" }] },
    { role: "user", content: [{ type: "text", text: "你好" }] },
    { role: "assistant", content: [{ type: "text", text: "您好" }, { type: "tool-call" }] },
  ] as never);
  expect(history).toEqual([
    { role: "user", text: "你好" },
    { role: "assistant", text: "您好" },
  ]);
});

test("sse parser handles split chunks", async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode("event: delta\nda"));
      controller.enqueue(encoder.encode('ta: {"text":"你"}\n\nevent: done\ndata: {}\n\n'));
      controller.close();
    },
  });
  const events = [];
  for await (const event of parseSseStream(stream)) events.push(event);
  expect(events).toEqual([
    { event: "delta", data: { text: "你" } },
    { event: "done", data: {} },
  ]);
});

test("adapter streams deltas, tool status and ticket preview", async () => {
  const onTicketPreview = vi.fn();
  const onToolStatus = vi.fn();
  const adapter = createAssistantAdapter(
    async () => sseResponse([
      ["tool", { name: "faq_search", status: "running" }],
      ["delta", { text: "先更新" }],
      ["delta", { text: "订阅。" }],
      ["ticket_preview", {
        preview: {
          category: "client_import", title: "连接失败无法使用",
          message: "更新订阅后仍然连接失败，请帮忙核查。",
          platform: "windows", urgency: "general",
          relatedOrderId: null, relatedOrderKind: null,
        },
      }],
      ["done", {}],
    ]),
    { onTicketPreview, onToolStatus, failureText: "失败", notEnabledText: "未启用" },
  );
  const results: unknown[] = [];
  for await (const result of adapter.run({
    messages: [{ role: "user", content: [{ type: "text", text: "连接失败" }] }],
    abortSignal: new AbortController().signal,
  } as never) as AsyncGenerator<unknown>) {
    results.push(result);
  }
  const last = results.at(-1) as { content: Array<{ text: string }> };
  expect(last.content[0].text).toBe("先更新订阅。");
  expect(onToolStatus).toHaveBeenCalledWith({ name: "faq_search", status: "running" });
  expect(onTicketPreview).toHaveBeenCalledWith(expect.objectContaining({
    category: "client_import",
  }));
});

test("adapter 503 says not enabled, never fakes an answer", async () => {
  const adapter = createAssistantAdapter(
    async () => new Response(JSON.stringify({ error: { code: "assistant_not_enabled" } }), { status: 503 }),
    { failureText: "失败", notEnabledText: "智能客服尚未启用" },
  );
  const results: unknown[] = [];
  for await (const result of adapter.run({
    messages: [{ role: "user", content: [{ type: "text", text: "你好" }] }],
    abortSignal: new AbortController().signal,
  } as never) as AsyncGenerator<unknown>) {
    results.push(result);
  }
  expect((results.at(-1) as { content: Array<{ text: string }> }).content[0].text)
    .toBe("智能客服尚未启用");
});

test("markdown renders list/link/code and escapes raw html", () => {
  render(
    <AssistantMarkdown
      text={"## 步骤\n- 打开[指导中心](https://example.com/guide)\n- 运行 `update`\n<script>alert(1)</script>"}
    />,
  );
  expect(screen.getByText("步骤")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "指导中心" })).toHaveAttribute(
    "href", "https://example.com/guide",
  );
  expect(screen.getByText("update")).toBeInTheDocument();
  expect(document.querySelector("script")).toBeNull();
  expect(document.body.textContent).toContain("<script>alert(1)</script>");
});

test("markdown jump buttons only for whitelisted portal views", () => {
  render(
    <AssistantMarkdown
      text={"[查看用量](#portal=usage) [去商城](#portal=marketplace) [坏链接](#portal=admin) [外链](#portal=evil)"}
    />,
  );
  const usage = screen.getByRole("link", { name: "查看用量" });
  expect(usage).toHaveAttribute("href", "#portal=usage");
  expect(usage.className).toContain("portal-assistant-jump");
  expect(screen.getByRole("link", { name: "去商城" })).toHaveAttribute(
    "href", "#portal=marketplace",
  );
  expect(screen.queryByRole("link", { name: "坏链接" })).toBeNull();
  expect(screen.queryByRole("link", { name: "外链" })).toBeNull();
});

const TICKET: PortalSupportTicket = {
  id: "supt_abc123_def456",
  category: "subscription",
  clientTarget: "clash",
  status: "OPEN",
  assigned: false,
  messageLength: 12,
  submittedAt: "2026-12-14T00:00:00.000Z",
  updatedAt: "2026-12-14T00:00:00.000Z",
  lastMessageAt: null,
  subscriptionRequestRef: null,
  title: "付款后余额未到账",
  platform: null,
  urgency: "general",
  contactEmail: null,
  relatedOrderId: null,
  relatedOrderKind: null,
  relatedOrder: null,
};

function mockClient(respondAssistant: PortalSupportClient["respondAssistant"]) {
  const client: PortalSupportClient = {
    create: vi.fn(async () => ({ request: TICKET, replayed: false })),
    list: vi.fn(async () => ({ items: [TICKET], nextCursor: null, hasNext: false })),
    detail: vi.fn(async () => ({
      request: TICKET,
      messages: [{
        id: "supm_abc123_aaa111", authorRole: "user",
        body: "付款后余额未到账", createdAt: "2026-12-14T00:00:00.000Z",
      }],
      nextCursor: null,
      hasNext: false,
    })),
    reply: vi.fn(async () => { throw new Error("unused"); }),
    respondAssistant,
  };
  return client;
}

test("drawer defaults to AI chat: welcome, 4 suggestions, streamed reply, ticket fallback", async () => {
  const respondAssistant = vi.fn(async () => sseResponse([
    ["delta", { text: "先更新订阅，" }],
    ["delta", { text: "或换一条线路再试。" }],
    ["done", {}],
  ]));
  render(
    <PortalSupportDrawer
      locale="zh"
      open
      onClose={vi.fn()}
      supportClient={mockClient(respondAssistant)}
      sessionRef="cognito_read_only"
    />,
  );
  expect(screen.getByText(/我是FlinkVPN智能客服/)).toBeInTheDocument();
  for (const label of [
    "如何购买或续费套餐？", "付款后余额未到账怎么办？",
    "连接失败怎么办？", "如何重置订阅链接？",
  ]) {
    expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
  }
  expect(screen.getByLabelText("附件上传即将支持")).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "连接失败怎么办？" }));
  await waitFor(() => {
    expect(document.body.textContent).toContain("先更新订阅，或换一条线路再试。");
  });
  expect(respondAssistant).toHaveBeenCalledWith(expect.objectContaining({
    sessionRef: "cognito_read_only",
    messages: [{ role: "user", text: "连接失败怎么办？" }],
  }));
  // Copy / regenerate actions exist on the assistant reply.
  expect(screen.getByLabelText("复制回复")).toBeInTheDocument();
  expect(screen.getByLabelText("重新生成")).toBeInTheDocument();

  // Guided ticket collection remains as fallback.
  fireEvent.click(screen.getByRole("button", { name: "直接提交工单（分步填写）" }));
  expect(screen.getByText(/先选一下问题类型/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "返回 AI 智能客服对话" }));
  expect(document.body.textContent).toContain("先更新订阅，或换一条线路再试。");
});

test("composer sends on Enter and shows stop while generating", async () => {
  let release: (() => void) | null = null;
  const respondAssistant = vi.fn(async ({ signal }: { signal: AbortSignal }) => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        controller.enqueue(encoder.encode(
          'event: delta\ndata: {"text":"正在查询…"}\n\n',
        ));
        release = () => {
          controller.enqueue(encoder.encode("event: done\ndata: {}\n\n"));
          controller.close();
        };
        signal.addEventListener("abort", () => {
          try { controller.close(); } catch { /* closed */ }
        });
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  });
  render(
    <PortalSupportDrawer
      locale="zh"
      open
      onClose={vi.fn()}
      supportClient={mockClient(respondAssistant as never)}
      sessionRef="cognito_read_only"
    />,
  );
  const input = screen.getByLabelText("输入消息");
  fireEvent.change(input, { target: { value: "我的订单状态" } });
  fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
  await waitFor(() => {
    expect(screen.getByLabelText("停止生成")).toBeInTheDocument();
  });
  expect(document.body.textContent).toContain("正在查询…");
  (release as (() => void) | null)?.();
  await waitFor(() => {
    expect(screen.queryByLabelText("停止生成")).toBeNull();
  });
});

test("ticket preview only creates after user confirmation", async () => {
  const respondAssistant = vi.fn(async () => sseResponse([
    ["delta", { text: "已整理好工单，请确认。" }],
    ["ticket_preview", {
      preview: {
        category: "subscription", title: "付款后余额未到账",
        message: "付款成功后余额没有增加，请帮忙核查到账状态。",
        platform: null, urgency: "urgent",
        relatedOrderId: null, relatedOrderKind: null,
      },
    }],
    ["done", {}],
  ]));
  const client = mockClient(respondAssistant);
  render(
    <PortalSupportDrawer
      locale="zh"
      open
      onClose={vi.fn()}
      supportClient={client}
      sessionRef="cognito_read_only"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "付款后余额未到账怎么办？" }));
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "确认提交工单" })).toBeInTheDocument();
  });
  expect(client.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认提交工单" }));
  await waitFor(() => {
    expect(client.create).toHaveBeenCalledTimes(1);
  });
  expect(client.create).toHaveBeenCalledWith(expect.objectContaining({
    category: "subscription",
    title: "付款后余额未到账",
    urgency: "urgent",
    idempotencyKey: expect.stringMatching(/^support-/),
  }));
  // Lands on the created ticket detail.
  await waitFor(() => {
    expect(document.body.textContent).toContain("supt_abc123_def456");
  });
});

test("assistant 503 in drawer shows not-enabled copy with ticket fallback", async () => {
  const respondAssistant = vi.fn(async () => new Response(
    JSON.stringify({ error: { code: "assistant_not_enabled" } }),
    { status: 503, headers: { "content-type": "application/json" } },
  ));
  render(
    <PortalSupportDrawer
      locale="zh"
      open
      onClose={vi.fn()}
      supportClient={mockClient(respondAssistant)}
      sessionRef="cognito_read_only"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "如何购买或续费套餐？" }));
  await waitFor(() => {
    expect(document.body.textContent).toContain("智能客服尚未启用");
  });
  expect(screen.getByRole("button", { name: "直接提交工单（分步填写）" })).toBeInTheDocument();
});
