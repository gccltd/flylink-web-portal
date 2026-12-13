import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { PortalGuideCenter } from "../features/user-portal/guide/portal-guide-center";
import { PortalSupportDrawer } from "../features/user-portal/support/portal-support-drawer";
import type {
  PortalSupportClient,
  PortalSupportTicket,
} from "../features/user-portal/support/support-client";
import type { PortalCoinCommerceClient } from "../features/user-portal/commerce";
import type { PortalRechargeClient } from "../features/user-portal/recharge";

const TICKET: PortalSupportTicket = {
  id: "supt_abc123_def456",
  category: "subscription",
  clientTarget: "clash",
  status: "OPEN",
  assigned: false,
  messageLength: 12,
  submittedAt: "2026-12-12T00:00:00.000Z",
  updatedAt: "2026-12-12T00:00:00.000Z",
  lastMessageAt: null,
  subscriptionRequestRef: null,
  title: "订单付款后未到账",
  platform: null,
  urgency: "general",
  contactEmail: null,
  relatedOrderId: "ord-rel-1",
  relatedOrderKind: "commerce",
  relatedOrder: {
    id: "ord-rel-1", kind: "commerce", status: "captured",
    amountUnits: 300, createdAt: "2026-12-12T00:00:00.000Z",
  },
};

function mockSupportClient(): PortalSupportClient {
  return {
    create: vi.fn(async () => ({ request: TICKET, replayed: false })),
    list: vi.fn(async () => ({ items: [TICKET], nextCursor: null, hasNext: false })),
    detail: vi.fn(async () => ({
      request: TICKET,
      messages: [{
        id: "supm_abc123_aaa111", authorRole: "user",
        body: "订单付款后未到账", createdAt: "2026-12-12T00:00:00.000Z",
      }],
      nextCursor: null,
      hasNext: false,
    })),
    reply: vi.fn(async () => { throw new Error("unused"); }),
  };
}

function mockCommerceClient() {
  return {
    listOrders: vi.fn(async () => ({
      orders: [{
        orderRef: "ord-rel-1",
        offer: { title: { zh: "标准月付", en: "Monthly" } },
        amountUnits: 300,
        paymentStatus: "captured",
        createdAt: "2026-12-12T00:00:00.000Z",
      }],
      nextCursor: null,
    })),
  } as unknown as PortalCoinCommerceClient;
}

function mockRechargeClient() {
  return {
    listOrders: vi.fn(async () => [{
      orderRef: "pay-rel-1",
      status: "credited",
      amountMinor: 3000,
      currency: "CNY",
      currencyExponent: 2,
      createdAt: "2026-12-11T00:00:00.000Z",
    }]),
  } as unknown as PortalRechargeClient;
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

test("guide center: search filters + highlights, clear restores, empty state offers support", () => {
  const onOpenSupport = vi.fn();
  render(
    <PortalGuideCenter locale="zh" onOpenSupport={onOpenSupport} onNavigate={vi.fn()}>
      {() => <div>配置向导占位</div>}
    </PortalGuideCenter>,
  );
  expect(screen.getByRole("heading", { name: "指导中心" })).toBeInTheDocument();
  expect(screen.getAllByText("快速上手").length).toBeGreaterThan(0);
  expect(screen.getByText("热门问题")).toBeInTheDocument();
  expect(screen.getByText("平台指南")).toBeInTheDocument();

  const search = screen.getByLabelText("搜索指导中心");
  fireEvent.change(search, { target: { value: "导入" } });
  expect(document.querySelectorAll("mark").length).toBeGreaterThan(0);
  expect(document.body.textContent).toContain("如何导入订阅链接？");
  expect(screen.queryByText("如何购买或续费套餐？")).toBeNull();

  fireEvent.click(screen.getByLabelText("清空搜索"));
  expect(search).toHaveValue("");
  expect(screen.getByText("如何购买或续费套餐？")).toBeInTheDocument();

  fireEvent.change(search, { target: { value: "不存在的问题xyz" } });
  expect(screen.getByText(/没有找到与/)).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: "联系人工客服" })[0]);
  expect(onOpenSupport).toHaveBeenCalledWith("other");
});

test("guide center: quick entry opens tutorial detail, platform preselects wizard, human entry prefills category", () => {
  const onOpenSupport = vi.fn();
  const intents: Array<{ platform?: string; autoStart: boolean }> = [];
  render(
    <PortalGuideCenter locale="zh" onOpenSupport={onOpenSupport} onNavigate={vi.fn()}>
      {(intent) => {
        intents.push(intent);
        return <div>向导 {intent.platform ?? "未选平台"}</div>;
      }}
    </PortalGuideCenter>,
  );
  fireEvent.click(screen.getByRole("button", { name: /导入与连接/ }));
  expect(screen.getByText(/在客户端选择从 URL 导入并粘贴链接/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "打开配置向导" }));
  expect(intents.at(-1)).toMatchObject({ autoStart: true });

  fireEvent.click(screen.getByRole("button", { name: /Windows/ }));
  expect(intents.at(-1)).toMatchObject({ autoStart: true, platform: "windows" });
  expect(screen.getByText("向导 windows")).toBeInTheDocument();

  // FAQ fold: details/summary semantics.
  const summary = screen.getByText("连接失败怎么办？");
  fireEvent.click(summary);
  expect(screen.getByText(/先更新订阅，或换一条线路再试/)).toBeInTheDocument();

  const humanButtons = screen.getAllByRole("button", { name: "联系人工客服" });
  fireEvent.click(humanButtons.at(-1)!);
  expect(onOpenSupport).toHaveBeenCalledWith("client_import");
});

test("guide center: split layout, welcome start reuses wizard, contact opens support", () => {
  const onOpenSupport = vi.fn();
  const intents: Array<{ platform?: string; autoStart: boolean }> = [];
  render(
    <PortalGuideCenter locale="zh" onOpenSupport={onOpenSupport} onNavigate={vi.fn()}>
      {(intent) => {
        intents.push(intent);
        return <div>向导占位</div>;
      }}
    </PortalGuideCenter>,
  );
  // No card containers anywhere in the guide center.
  expect(document.querySelector(".portal-guide-card")).toBeNull();
  expect(document.querySelector(".portal-guide-split")).not.toBeNull();
  expect(screen.getByText("欢迎使用")).toBeInTheDocument();
  expect(screen.getByText("没有找到答案？")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /开始配置/ }));
  expect(intents.at(-1)).toMatchObject({ autoStart: true });
  fireEvent.click(screen.getByRole("button", { name: "联系人工客服" }));
  expect(onOpenSupport).toHaveBeenCalledWith("client_import");
});

function drawerProps(client = mockSupportClient()) {
  return {
    locale: "zh" as const,
    onClose: vi.fn(),
    supportClient: client,
    sessionRef: "cognito_read_only",
    contactEmail: "mock@example.com",
    orderClients: {
      commerceClient: mockCommerceClient(),
      rechargeClient: mockRechargeClient(),
      sessionRef: "cognito_read_only",
    },
  };
}

function sendChat(text: string) {
  const input = screen.getByLabelText("输入消息");
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
}

test("support drawer: progressive chat collects fields, edits, submits a real ticket", async () => {
  const client = mockSupportClient();
  const props = drawerProps(client);
  render(<PortalSupportDrawer {...props} open />);
  expect(screen.getByRole("dialog", { name: "AI 智能客服" })).toBeInTheDocument();
  // Attachment is explicitly disabled (no backend upload).
  const attach = screen.getByRole("button", { name: "附件上传即将支持" });
  expect(attach).toBeDisabled();
  expect(screen.getByText("附件上传即将支持")).toBeInTheDocument();
  // No ticket list request until the tickets panel opens.
  expect(client.list).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "订阅与套餐" }));
  fireEvent.click(screen.getByRole("button", { name: "Windows" }));
  sendChat("短");
  expect(screen.getByText(/标题需为 6–100 字/)).toBeInTheDocument();
  sendChat("订单付款后未到账");
  sendChat("这个订单付款后没有到账，请核查");
  fireEvent.click(screen.getByRole("button", { name: "较急" }));
  fireEvent.click(screen.getByRole("button", { name: "不关联订单" }));
  fireEvent.click(screen.getByRole("button", { name: "使用 mock@example.com" }));

  // Summary card: edit the title, then submit.
  expect(screen.getByLabelText("工单内容确认")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "修改 问题标题" }));
  sendChat("订单付款后一直未到账");
  expect(screen.getByLabelText("工单内容确认")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "提交工单" }));
  await waitFor(() => expect(client.create).toHaveBeenCalledWith(
    expect.objectContaining({
      category: "subscription",
      platform: "windows",
      title: "订单付款后一直未到账",
      message: "这个订单付款后没有到账，请核查",
      urgency: "urgent",
      contactEmail: "mock@example.com",
    }),
  ));
  expect(await screen.findByText(/工单已提交，编号 supt_abc123_def456/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "查看我的工单" })).toBeInTheDocument();
});

test("support drawer: history survives close/reopen and secondary panels, no refetch", async () => {
  const client = mockSupportClient();
  const props = drawerProps(client);
  const { rerender } = render(<PortalSupportDrawer {...props} open />);
  fireEvent.click(screen.getByRole("button", { name: "客户端导入与连接" }));
  fireEvent.click(screen.getByRole("button", { name: "跳过" }));
  sendChat("草稿标题六个字");

  // Tickets secondary panel loads once; back to chat keeps the draft.
  fireEvent.click(screen.getByRole("button", { name: "我的工单" }));
  expect(await screen.findByText(new RegExp(TICKET.id))).toBeInTheDocument();
  expect(client.list).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "返回对话" }));
  expect(screen.getByText("草稿标题六个字")).toBeInTheDocument();

  // FAQ secondary panel shares the guide FAQ data.
  fireEvent.click(screen.getByRole("button", { name: "常见问题" }));
  expect(screen.getByText("连接失败怎么办？")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "返回对话" }));

  // Close + reopen: history restored, list not refetched.
  rerender(<PortalSupportDrawer {...props} open={false} />);
  rerender(<PortalSupportDrawer {...props} open />);
  expect(screen.getByText("草稿标题六个字")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "我的工单" }));
  expect(await screen.findByText(new RegExp(TICKET.id))).toBeInTheDocument();
  expect(client.list).toHaveBeenCalledTimes(1);

  fireEvent.keyDown(document, { key: "Escape" });
  expect(props.onClose).toHaveBeenCalled();
});

test("support drawer: order secondary panel loads on demand, select backfills chat", async () => {
  const client = mockSupportClient();
  const commerce = mockCommerceClient();
  const recharge = mockRechargeClient();
  render(
    <PortalSupportDrawer
      locale="zh"
      open
      onClose={vi.fn()}
      supportClient={client}
      sessionRef="cognito_read_only"
      orderClients={{
        commerceClient: commerce,
        rechargeClient: recharge,
        sessionRef: "cognito_read_only",
      }}
    />,
  );
  expect(commerce.listOrders).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "订阅与套餐" }));
  fireEvent.click(screen.getByRole("button", { name: "跳过" }));
  sendChat("订单付款后未到账");
  sendChat("这个订单付款后没有到账，请核查");
  fireEvent.click(screen.getByRole("button", { name: "一般" }));
  fireEvent.click(screen.getByRole("button", { name: "选择订单" }));
  expect(await screen.findByText("ord-rel-1")).toBeInTheDocument();
  expect(commerce.listOrders).toHaveBeenCalledTimes(1);
  expect(recharge.listOrders).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText("搜索订单"), { target: { value: "pay-rel" } });
  expect(screen.queryByText("ord-rel-1")).toBeNull();
  fireEvent.change(screen.getByLabelText("搜索订单"), { target: { value: "" } });
  expect(commerce.listOrders).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: /标准月付/ }));
  // Back in chat at the email step with the order linked in history.
  expect(screen.getByText(/关联订单 ord-rel-1/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "不留邮箱" }));
  expect(screen.getByText(/标准月付 · ord-rel-1/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "提交工单" }));
  await waitFor(() => expect(client.create).toHaveBeenCalledWith(
    expect.objectContaining({
      relatedOrderId: "ord-rel-1",
      relatedOrderKind: "commerce",
      category: "subscription",
    }),
  ));
});

test("support drawer: prefill auto-links the order from the order detail entry", async () => {
  const client = mockSupportClient();
  render(
    <PortalSupportDrawer
      locale="zh"
      open
      onClose={vi.fn()}
      supportClient={client}
      sessionRef="cognito_read_only"
      prefill={{
        seq: 1,
        tab: "submit",
        category: "subscription",
        relatedOrder: {
          id: "pay-rel-9", kind: "recharge", label: "Coins 充值订单",
          status: "credited", amountLabel: "30.00 CNY",
          createdAt: "2026-12-12T00:00:00.000Z",
        },
      }}
    />,
  );
  expect(await screen.findByText(/已为你关联订单 pay-rel-9/)).toBeInTheDocument();
  // Category prefilled: the flow starts at the platform question.
  expect(screen.getByRole("button", { name: "Windows" })).toBeInTheDocument();
});
