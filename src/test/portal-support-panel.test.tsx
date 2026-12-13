import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { PortalSupportPanel } from "../features/user-portal/support/portal-support-panel";
import {
  PortalSupportClientError,
  type PortalSupportClient,
  type PortalSupportDetail,
  type PortalSupportTicket,
} from "../features/user-portal/support/support-client";

const TICKET: PortalSupportTicket = {
  id: "supt_abc123_def456",
  category: "client_import",
  clientTarget: "clash",
  status: "WAITING_USER",
  assigned: true,
  messageLength: 12,
  submittedAt: "2026-12-12T00:00:00.000Z",
  updatedAt: "2026-12-12T01:00:00.000Z",
  lastMessageAt: "2026-12-12T01:00:00.000Z",
  subscriptionRequestRef: null,
  title: "导入订阅后一直连不上",
  platform: "windows",
  urgency: "urgent",
  contactEmail: "mock@example.com",
  relatedOrderId: null,
  relatedOrderKind: null,
  relatedOrder: null,
};

function detailWith(agentBody: string): PortalSupportDetail {
  return {
    request: TICKET,
    messages: [
      { id: "supm_abc123_aaa111", authorRole: "user", body: "导入订阅后一直连不上", createdAt: "2026-12-12T00:00:00.000Z" },
      { id: "supm_abc123_bbb222", authorRole: "support_agent", body: agentBody, createdAt: "2026-12-12T01:00:00.000Z" },
    ],
    nextCursor: null,
    hasNext: false,
  };
}

function mockClient(overrides: Partial<PortalSupportClient> = {}): PortalSupportClient {
  return {
    create: vi.fn(async () => ({ request: { ...TICKET, status: "OPEN" as const }, replayed: false })),
    list: vi.fn(async () => ({ items: [TICKET], nextCursor: null, hasNext: false })),
    detail: vi.fn(async () => detailWith("请提供客户端版本")),
    reply: vi.fn(async () => ({
      message: { id: "supm_abc123_ccc333", authorRole: "user", body: "版本是 1.2.3", createdAt: "2026-12-12T02:00:00.000Z" },
      request: { id: TICKET.id, status: "IN_PROGRESS" as const, updatedAt: "2026-12-12T02:00:00.000Z" },
      reopened: false,
      replayed: false,
    })),
    ...overrides,
  };
}

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

test("support center header, tabs keep the draft, table shows the ticket", async () => {
  const client = mockClient();
  render(
    <PortalSupportPanel
      locale="zh"
      supportClient={client}
      sessionRef="cognito_read_only"
      contactEmail="mock@example.com"
    />,
  );
  expect(screen.getByRole("heading", { name: "支持中心" })).toBeInTheDocument();
  expect(screen.getByText(/我们随时为您提供帮助/)).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "提交工单" })).toHaveAttribute("aria-selected", "true");
  // Bottom table on the submit tab.
  expect(await screen.findByText(TICKET.id)).toBeInTheDocument();
  expect(screen.getAllByText("已回复").length).toBeGreaterThan(0);
  expect(screen.getByText("导入订阅后一直连不上")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("问题标题"), { target: { value: "草稿标题六个字" } });
  fireEvent.click(screen.getByRole("tab", { name: "我的工单" }));
  expect(screen.getByRole("tab", { name: "我的工单" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByLabelText("搜索工单")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "常见问题" }));
  expect(screen.getAllByText("如何导入订阅链接？").length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("tab", { name: "提交工单" }));
  expect(screen.getByLabelText("问题标题")).toHaveValue("草稿标题六个字");
});

test("detail shows basic info, description, progress and reply works", async () => {
  let replied = false;
  const client = mockClient({
    detail: vi.fn(async () => replied
      ? { ...detailWith("请提供客户端版本"), request: { ...TICKET, status: "IN_PROGRESS" as const } }
      : detailWith("请提供客户端版本")),
    reply: vi.fn(async () => {
      replied = true;
      return {
        message: { id: "supm_abc123_ccc333", authorRole: "user", body: "版本是 1.2.3", createdAt: "2026-12-12T02:00:00.000Z" },
        request: { id: TICKET.id, status: "IN_PROGRESS" as const, updatedAt: "2026-12-12T02:00:00.000Z" },
        reopened: false,
        replayed: false,
      };
    }),
  });
  render(<PortalSupportPanel locale="zh" supportClient={client} sessionRef="cognito_read_only" />);
  fireEvent.click(await screen.findByRole("button", { name: "查看详情" }));
  expect(await screen.findByText("请提供客户端版本")).toBeInTheDocument();
  expect(screen.getAllByText("Windows").length).toBeGreaterThan(0);
  expect(screen.getAllByText("较急").length).toBeGreaterThan(0);
  expect(screen.getByText("mock@example.com")).toBeInTheDocument();
  expect(screen.getByText(/暂无附件/)).toBeInTheDocument();
  expect(screen.getByLabelText("处理进度")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("补充信息"), { target: { value: "版本是 1.2.3" } });
  fireEvent.click(screen.getByRole("button", { name: "发送回复" }));
  expect(await screen.findByText("版本是 1.2.3")).toBeInTheDocument();
  expect(client.reply).toHaveBeenCalledWith(expect.objectContaining({
    ticketId: TICKET.id,
    message: "版本是 1.2.3",
    idempotencyKey: expect.stringMatching(/^support-[0-9a-f-]{36}$/),
  }));
  expect((await screen.findAllByText("处理中")).length).toBeGreaterThan(0);
});

test("create validates title/description/email, counts live, sends new fields once", async () => {
  let release: (() => void) | null = null;
  const client = mockClient({
    list: vi.fn(async () => ({ items: [], nextCursor: null, hasNext: false })),
    create: vi.fn(() => new Promise<{ request: PortalSupportTicket; replayed: boolean }>((resolve) => {
      release = () => resolve({ request: { ...TICKET, status: "OPEN" as const }, replayed: false });
    })),
  });
  render(
    <PortalSupportPanel
      locale="zh"
      supportClient={client}
      sessionRef="cognito_read_only"
      contactEmail="mock@example.com"
    />,
  );
  expect(await screen.findByText(/暂无工单/)).toBeInTheDocument();
  // Attachment area is a disabled notice, never a file input.
  expect(screen.getByText("附件上传即将支持")).toBeInTheDocument();
  expect(document.querySelector('input[type="file"]')).toBeNull();
  expect(screen.getByLabelText("联系邮箱")).toHaveValue("mock@example.com");

  const submit = screen.getByRole("button", { name: "提交工单" });
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByLabelText("问题标题"), { target: { value: "短标题" } });
  expect(screen.getByText("3 / 100")).toBeInTheDocument();
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByLabelText("问题标题"), {
    target: { value: "导入订阅后一直连不上" },
  });
  fireEvent.change(screen.getByLabelText("问题描述"), {
    target: { value: "导入订阅后一直连不上，请帮忙看看" },
  });
  expect(screen.getByText("16 / 1200")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Windows" }));
  expect(screen.getByRole("button", { name: "Windows" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "较急" }));
  expect(submit).toBeEnabled();

  fireEvent.click(submit);
  fireEvent.click(submit);
  expect(client.create).toHaveBeenCalledTimes(1);
  expect(submit).toBeDisabled();
  await act(async () => { release?.(); });
  expect(await screen.findByText(/工单已提交，编号 supt_abc123_def456/)).toBeInTheDocument();
  expect(client.create).toHaveBeenCalledWith(expect.objectContaining({
    category: "client_import",
    title: "导入订阅后一直连不上",
    platform: "windows",
    urgency: "urgent",
    contactEmail: "mock@example.com",
    message: "导入订阅后一直连不上，请帮忙看看",
    idempotencyKey: expect.stringMatching(/^support-[0-9a-f-]{36}$/),
  }));

  // Invalid email blocks submit; clear resets the form.
  fireEvent.click(screen.getByRole("button", { name: "返回工单列表" }));
  fireEvent.click(screen.getByRole("tab", { name: "提交工单" }));
  fireEvent.change(screen.getByLabelText("问题标题"), { target: { value: "导入订阅后一直连不上" } });
  fireEvent.change(screen.getByLabelText("问题描述"), {
    target: { value: "导入订阅后一直连不上，请帮忙看看" },
  });
  fireEvent.change(screen.getByLabelText("联系邮箱"), { target: { value: "not-an-email" } });
  expect(screen.getByText(/邮箱格式不正确/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "提交工单" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "清空" }));
  expect(screen.getByLabelText("问题标题")).toHaveValue("");
  expect(screen.getByLabelText("问题描述")).toHaveValue("");
  expect(screen.getByLabelText("联系邮箱")).toHaveValue("mock@example.com");
});

test("search and filters reload the list with status/category/q; refresh re-queries", async () => {
  vi.useFakeTimers();
  const client = mockClient();
  render(<PortalSupportPanel locale="zh" supportClient={client} sessionRef="cognito_read_only" />);
  await act(async () => { await Promise.resolve(); });
  expect(client.list).toHaveBeenCalledTimes(1);

  fireEvent.change(screen.getByLabelText("状态筛选"), { target: { value: "WAITING_USER" } });
  await act(async () => { await Promise.resolve(); });
  expect(client.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: "WAITING_USER" }));

  fireEvent.change(screen.getByLabelText("类型筛选"), { target: { value: "subscription" } });
  await act(async () => { await Promise.resolve(); });
  expect(client.list).toHaveBeenLastCalledWith(expect.objectContaining({
    status: "WAITING_USER", category: "subscription",
  }));

  fireEvent.change(screen.getByLabelText("搜索工单"), { target: { value: "supt_abc" } });
  await act(async () => { vi.advanceTimersByTime(450); });
  await act(async () => { await Promise.resolve(); });
  expect(client.list).toHaveBeenLastCalledWith(expect.objectContaining({ q: "supt_abc" }));

  const before = (client.list as ReturnType<typeof vi.fn>).mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  await act(async () => { await Promise.resolve(); });
  expect((client.list as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before + 1);
});

test("503 and 429 present distinct copy on create and keep the draft", async () => {
  const gated = mockClient({
    list: vi.fn(async () => ({ items: [], nextCursor: null, hasNext: false })),
    create: vi.fn(async () => { throw new PortalSupportClientError("not_enabled", false); }),
  });
  const first = render(
    <PortalSupportPanel locale="zh" supportClient={gated} sessionRef="cognito_read_only" />,
  );
  fireEvent.change(await screen.findByLabelText("问题标题"), {
    target: { value: "导入订阅后一直连不上" },
  });
  fireEvent.change(screen.getByLabelText("问题描述"), {
    target: { value: "导入订阅后一直连不上" },
  });
  fireEvent.click(screen.getByRole("button", { name: "提交工单" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/暂未启用或暂时不可用/);
  expect(screen.getByLabelText("问题标题")).toHaveValue("导入订阅后一直连不上");
  first.unmount();

  const limited = mockClient({
    list: vi.fn(async () => ({ items: [], nextCursor: null, hasNext: false })),
    create: vi.fn(async () => { throw new PortalSupportClientError("rate_limited", true, 45); }),
  });
  render(<PortalSupportPanel locale="zh" supportClient={limited} sessionRef="cognito_read_only" />);
  fireEvent.change(await screen.findByLabelText("问题标题"), {
    target: { value: "导入订阅后一直连不上" },
  });
  fireEvent.change(screen.getByLabelText("问题描述"), {
    target: { value: "导入订阅后一直连不上" },
  });
  fireEvent.click(screen.getByRole("button", { name: "提交工单" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/提交过于频繁，请约 45 秒后再试/);
});

test("detail polls silently and picks up a new agent reply", async () => {
  vi.useFakeTimers();
  let calls = 0;
  const client = mockClient({
    detail: vi.fn(async () => {
      calls += 1;
      return calls === 1
        ? detailWith("请提供客户端版本")
        : {
            ...detailWith("请提供客户端版本"),
            messages: [
              ...detailWith("请提供客户端版本").messages,
              { id: "supm_abc123_ddd444", authorRole: "support_agent", body: "已为你重置节点，请重试", createdAt: "2026-12-12T03:00:00.000Z" },
            ],
          };
    }),
  });
  render(
    <PortalSupportPanel
      locale="zh"
      supportClient={client}
      sessionRef="cognito_read_only"
      pollIntervalMs={1000}
    />,
  );
  await act(async () => { await Promise.resolve(); });
  fireEvent.click(screen.getByRole("button", { name: "查看详情" }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByText("请提供客户端版本")).toBeInTheDocument();
  await act(async () => { vi.advanceTimersByTime(1000); });
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByText("已为你重置节点，请重试")).toBeInTheDocument();
  expect(calls).toBeGreaterThanOrEqual(2);
});

test("old ticket with null title shows the category name in the table", async () => {
  const client = mockClient({
    list: vi.fn(async () => ({
      items: [{ ...TICKET, title: null, platform: null, contactEmail: null, urgency: "general" as const }],
      nextCursor: null,
      hasNext: false,
    })),
  });
  render(<PortalSupportPanel locale="zh" supportClient={client} sessionRef="cognito_read_only" />);
  expect(await screen.findByText(TICKET.id)).toBeInTheDocument();
  expect(screen.getAllByText("客户端导入与连接").length).toBeGreaterThan(0);
  await waitFor(() => expect(client.list).toHaveBeenCalled());
});
