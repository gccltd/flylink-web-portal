import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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

test("list shows my tickets with status; opening one shows timeline and reply works", async () => {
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
  expect(await screen.findByText("我的工单")).toBeInTheDocument();
  expect(screen.getByText("待你回复")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /客户端导入/ }));
  expect(await screen.findByText("请提供客户端版本")).toBeInTheDocument();
  expect(screen.getByText("客服")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("回复客服"), { target: { value: "版本是 1.2.3" } });
  fireEvent.click(screen.getByRole("button", { name: "发送回复" }));
  expect(await screen.findByText("版本是 1.2.3")).toBeInTheDocument();
  expect(client.reply).toHaveBeenCalledWith(expect.objectContaining({
    ticketId: TICKET.id,
    message: "版本是 1.2.3",
    idempotencyKey: expect.stringMatching(/^support-[0-9a-f-]{36}$/),
  }));
  expect(await screen.findByText("处理中")).toBeInTheDocument();
});

test("create form has no title field, submits category+message, opens the new ticket", async () => {
  const client = mockClient({
    list: vi.fn(async () => ({ items: [], nextCursor: null, hasNext: false })),
  });
  render(<PortalSupportPanel locale="zh" supportClient={client} sessionRef="cognito_read_only" />);
  expect(await screen.findByText(/暂无工单/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/标题/)).not.toBeInTheDocument();
  const submit = screen.getByRole("button", { name: "提交工单" });
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByLabelText("问题描述"), {
    target: { value: "导入订阅后一直连不上，请帮忙看看" },
  });
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  expect(await screen.findByText(/工单已提交/)).toBeInTheDocument();
  expect(client.create).toHaveBeenCalledWith(expect.objectContaining({
    category: "client_import",
    message: "导入订阅后一直连不上，请帮忙看看",
    idempotencyKey: expect.stringMatching(/^support-[0-9a-f-]{36}$/),
  }));
  const createArg = (client.create as ReturnType<typeof vi.fn>).mock.calls[0][0];
  expect(Object.keys(createArg).sort()).toEqual(
    ["category", "clientTarget", "idempotencyKey", "message", "sessionRef"]);
});

test("503 and 429 present distinct copy on create", async () => {
  const gated = mockClient({
    list: vi.fn(async () => ({ items: [], nextCursor: null, hasNext: false })),
    create: vi.fn(async () => { throw new PortalSupportClientError("not_enabled", false); }),
  });
  const first = render(
    <PortalSupportPanel locale="zh" supportClient={gated} sessionRef="cognito_read_only" />,
  );
  fireEvent.change(await screen.findByLabelText("问题描述"), {
    target: { value: "导入订阅后一直连不上" },
  });
  fireEvent.click(screen.getByRole("button", { name: "提交工单" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/暂未启用或暂时不可用/);
  first.unmount();

  const limited = mockClient({
    list: vi.fn(async () => ({ items: [], nextCursor: null, hasNext: false })),
    create: vi.fn(async () => { throw new PortalSupportClientError("rate_limited", true, 45); }),
  });
  render(<PortalSupportPanel locale="zh" supportClient={limited} sessionRef="cognito_read_only" />);
  fireEvent.change(await screen.findByLabelText("问题描述"), {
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
  fireEvent.click(screen.getByRole("button", { name: /客户端导入/ }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByText("请提供客户端版本")).toBeInTheDocument();
  await act(async () => { vi.advanceTimersByTime(1000); });
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByText("已为你重置节点，请重试")).toBeInTheDocument();
  expect(calls).toBeGreaterThanOrEqual(2);
});
