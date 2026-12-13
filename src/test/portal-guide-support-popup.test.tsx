import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { PortalGuideCenter } from "../features/user-portal/guide/portal-guide-center";
import { PortalSupportPopup } from "../features/user-portal/support/portal-support-popup";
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

test("support popup: draft survives close/reopen, tabs do not refetch, ESC closes", async () => {
  const client = mockSupportClient();
  const onClose = vi.fn();
  const props = {
    locale: "zh" as const,
    onClose,
    supportClient: client,
    sessionRef: "cognito_read_only",
    orderClients: {
      commerceClient: mockCommerceClient(),
      rechargeClient: mockRechargeClient(),
      sessionRef: "cognito_read_only",
    },
  };
  const { rerender } = render(<PortalSupportPopup {...props} open />);
  expect(screen.getByRole("dialog", { name: "支持中心" })).toBeInTheDocument();
  await waitFor(() => expect(client.list).toHaveBeenCalledTimes(1));

  fireEvent.change(screen.getByLabelText("问题标题"), {
    target: { value: "草稿标题六个字" },
  });
  // Tab round-trip: no remount, no duplicate list request.
  fireEvent.click(screen.getByRole("tab", { name: "我的工单" }));
  expect(await screen.findByText(TICKET.id)).toBeInTheDocument();
  expect(screen.getByText(/关联订单 ord-rel-1/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "常见问题" }));
  fireEvent.click(screen.getByRole("tab", { name: "提交工单" }));
  expect(screen.getByLabelText("问题标题")).toHaveValue("草稿标题六个字");
  expect(client.list).toHaveBeenCalledTimes(1);

  // Close + reopen: draft restored, still no refetch.
  rerender(<PortalSupportPopup {...props} open={false} />);
  rerender(<PortalSupportPopup {...props} open />);
  expect(screen.getByLabelText("问题标题")).toHaveValue("草稿标题六个字");
  expect(client.list).toHaveBeenCalledTimes(1);

  fireEvent.keyDown(document, { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});

test("support popup: order picker loads on demand once, selects and unlinks, submit carries the link", async () => {
  const client = mockSupportClient();
  const commerce = mockCommerceClient();
  const recharge = mockRechargeClient();
  render(
    <PortalSupportPopup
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
  // Orders are not fetched until the picker opens.
  expect(commerce.listOrders).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "选择订单" }));
  expect(await screen.findByText("ord-rel-1")).toBeInTheDocument();
  expect(screen.getByText("pay-rel-1")).toBeInTheDocument();
  expect(commerce.listOrders).toHaveBeenCalledTimes(1);
  expect(recharge.listOrders).toHaveBeenCalledTimes(1);

  // Search narrows locally without another request.
  fireEvent.change(screen.getByLabelText("搜索订单"), { target: { value: "pay-rel" } });
  expect(screen.queryByText("ord-rel-1")).toBeNull();
  fireEvent.change(screen.getByLabelText("搜索订单"), { target: { value: "" } });
  expect(commerce.listOrders).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: /标准月付/ }));
  expect(screen.getByText(/ord-rel-1 · 已完成 · 300 Coins/)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("问题标题"), {
    target: { value: "订单付款后未到账" },
  });
  fireEvent.change(screen.getByLabelText("问题描述"), {
    target: { value: "这个订单付款后没有到账，请核查" },
  });
  fireEvent.click(screen.getByRole("button", { name: "提交工单" }));
  await waitFor(() => expect(client.create).toHaveBeenCalledWith(
    expect.objectContaining({
      relatedOrderId: "ord-rel-1",
      relatedOrderKind: "commerce",
      category: "subscription",
    }),
  ));
  // Success clears the draft + link and opens the ticket detail.
  expect(await screen.findByText(/工单已提交/)).toBeInTheDocument();
});

test("support popup: prefill auto-links the order from the order detail entry", async () => {
  const client = mockSupportClient();
  render(
    <PortalSupportPopup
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
  expect(await screen.findByText(/pay-rel-9 · 已到账 · 30.00 CNY/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "取消关联" }));
  expect(screen.queryByText(/pay-rel-9/)).toBeNull();
  expect(screen.getByRole("button", { name: "选择订单" })).toBeInTheDocument();
});
