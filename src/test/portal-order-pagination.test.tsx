import { createElement, useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, test, vi } from "vitest";

import { PortalOrdersPanel } from "../features/user-portal/orders/portal-orders-panel";
import { PortalOrderDropdown } from "../features/user-portal/orders/portal-order-dropdown";
import {
  portalOrderPageWindow,
  readStoredOrderPageSize,
  storeOrderPageSize
} from "../features/user-portal/orders/portal-order-pagination-model";
import type { PortalPaymentOrder } from "../features/user-portal/user-portal-client";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function legacyOrder(index: number): PortalPaymentOrder {
  const day = String(28 - Math.floor(index / 24)).padStart(2, "0");
  const hour = String(23 - (index % 24)).padStart(2, "0");
  return {
    accessRequestRef: `access_request_${index}`,
    accessRequestStatus: "subscription_ready",
    amountMinor: 2_000,
    channel: "alipay",
    checkoutUrl: `https://example.test/checkout/pay_${index}`,
    createdAt: `2026-07-${day}T${hour}:00:00.000Z`,
    currency: "CNY",
    orderRef: `pay_${String(index).padStart(3, "0")}`,
    paidAt: `2026-07-${day}T${hour}:01:00.000Z`,
    paymentExpiresAt: `2026-07-${day}T${hour}:30:00.000Z`,
    planId: "monthly_basic",
    planLabel: `套餐 ${index}`,
    providerOrderRef: `provider_pay_${index}`,
    qrCode: `https://example.test/qr/pay_${index}`,
    status: "paid_access_delivered",
    urlScheme: `alipay://pay_${index}`,
    safety: { noRawMerchantKey: true, noRawProviderPayload: true }
  } as PortalPaymentOrder;
}

function renderPanel(orderCount = 25, sessionRef = "session_pagination") {
  const listOrders = vi.fn().mockResolvedValue({ orders: [], nextCursor: null });
  const commerceClient = { listOrders, getOrder: vi.fn() };
  function Harness() {
    const [search, setSearch] = useState("");
    return createElement(PortalOrdersPanel, {
      locale: "zh",
      commerceClient: commerceClient as never,
      sessionRef,
      sessionGeneration: 1,
      onSessionInvalid: vi.fn(),
      legacyPaymentOrders: Array.from({ length: orderCount }, (_, i) => legacyOrder(i)),
      orderSearch: search,
      onOrderSearchChange: setSearch,
      serviceOrders: [],
      selectedServiceOrderRef: null,
      onOpenServiceOrder: vi.fn(),
      onOpenMarketplace: vi.fn()
    });
  }
  const view = render(createElement(Harness));
  return { ...view, listOrders };
}

function chooseDropdown(label: string, optionLabel: string) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label}`) }));
  fireEvent.click(screen.getByRole("option", { name: optionLabel }));
}

describe("PortalOrderDropdown", () => {
  test("opens, selects, closes on outside click and Escape, keyboard navigates", () => {
    const onChange = vi.fn();
    render(createElement(PortalOrderDropdown, {
      label: "状态",
      value: "all",
      options: [
        { value: "all", label: "全部状态" },
        { value: "done", label: "已完成" },
        { value: "closed", label: "已关闭" }
      ],
      onChange
    }));
    const trigger = screen.getByRole("button", { name: /^状态/ });
    fireEvent.click(trigger);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    // Menu is portalled to body, outside the trigger's subtree.
    expect(trigger.contains(screen.getByRole("listbox"))).toBe(false);
    expect(screen.getByRole("option", { name: "全部状态" }))
      .toHaveAttribute("aria-selected", "true");

    // Outside click closes without selecting.
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();

    // Keyboard: ArrowDown opens, ArrowDown + Enter selects the next option.
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("done");
    expect(screen.queryByRole("listbox")).toBeNull();

    // Escape closes.
    fireEvent.click(trigger);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  test("only one dropdown is open at a time", () => {
    render(createElement("div", null,
      createElement(PortalOrderDropdown, {
        label: "甲", value: "a",
        options: [{ value: "a", label: "甲一" }], onChange: vi.fn()
      }),
      createElement(PortalOrderDropdown, {
        label: "乙", value: "b",
        options: [{ value: "b", label: "乙一" }], onChange: vi.fn()
      })
    ));
    fireEvent.click(screen.getByRole("button", { name: /^甲/ }));
    expect(screen.getAllByRole("listbox")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /^乙/ }));
    expect(screen.getAllByRole("listbox")).toHaveLength(1);
    expect(screen.getByRole("option", { name: "乙一" })).toBeInTheDocument();
  });
});

describe("portalOrderPageWindow", () => {
  test("windows long page lists with ellipses", () => {
    expect(portalOrderPageWindow(1, 3)).toEqual([1, 2, 3]);
    expect(portalOrderPageWindow(1, 20)).toEqual([1, 2, "ellipsis", 20]);
    expect(portalOrderPageWindow(10, 20))
      .toEqual([1, "ellipsis", 9, 10, 11, "ellipsis", 20]);
    expect(portalOrderPageWindow(20, 20)).toEqual([1, "ellipsis", 19, 20]);
  });

  test("page size preference is stored per account", () => {
    expect(readStoredOrderPageSize("acct-a")).toBe(10);
    storeOrderPageSize("acct-a", 50);
    expect(readStoredOrderPageSize("acct-a")).toBe(50);
    expect(readStoredOrderPageSize("acct-b")).toBe(10);
    expect(readStoredOrderPageSize(null)).toBe(10);
  });
});

describe("PortalOrdersPanel pagination", () => {
  test("pages loaded records 10 per page with prev/next and page numbers", async () => {
    renderPanel(25);
    const table = await screen.findByRole("table", { name: "订单流水" });
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(11));
    expect(screen.getByText(/已加载 25 条记录 \| 当前显示 1–10 条/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "上一页" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "第 1 页" }))
      .toHaveAttribute("aria-current", "page");

    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    expect(screen.getByText(/当前显示 11–20 条/)).toBeInTheDocument();
    expect(within(table).getAllByRole("row")).toHaveLength(11);

    fireEvent.click(screen.getByRole("button", { name: "第 3 页" }));
    expect(screen.getByText(/当前显示 21–25 条/)).toBeInTheDocument();
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "上一页" }));
    expect(screen.getByText(/当前显示 11–20 条/)).toBeInTheDocument();
  });

  test("page size 20 re-requests the server list, returns to page one and persists", async () => {
    const { listOrders } = renderPanel(25, "session_pagesize");
    await screen.findByText(/已加载 25 条记录/);
    fireEvent.click(screen.getByRole("button", { name: "第 3 页" }));
    expect(screen.getByText(/当前显示 21–25 条/)).toBeInTheDocument();
    const callsBefore = listOrders.mock.calls.length;

    chooseDropdown("每页", "20 条");
    expect(screen.getByText(/当前显示 1–20 条/)).toBeInTheDocument();
    // Server re-request with the new limit, exactly one extra call.
    await waitFor(() => expect(listOrders.mock.calls.length).toBe(callsBefore + 1));
    expect(listOrders).toHaveBeenLastCalledWith({
      sessionRef: "session_pagesize",
      limit: 20
    });
    expect(readStoredOrderPageSize("session_pagesize")).toBe(20);
  });

  test("stored page size is restored on re-entry", async () => {
    storeOrderPageSize("session_restore", 50);
    renderPanel(25, "session_restore");
    expect(await screen.findByText(/当前显示 1–25 条/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^每页/ }))
      .toHaveAttribute("data-value", "50");
  });

  test("search returns to the first page and clamps the page count", async () => {
    renderPanel(25);
    await screen.findByText(/已加载 25 条记录/);
    fireEvent.click(screen.getByRole("button", { name: "第 3 页" }));
    expect(screen.getByText(/当前显示 21–25 条/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "搜索订单" }), {
      target: { value: "pay_024" }
    });
    await waitFor(() =>
      expect(screen.getByText(/已加载 1 条记录 \| 当前显示 1–1 条/)).toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "上一页" })).toBeDisabled();
  });

  test("zero records shows the empty state with a disabled pager", async () => {
    renderPanel(0);
    expect(await screen.findByText(/已加载 0 条记录 \| 当前显示 0–0 条/))
      .toBeInTheDocument();
    expect(screen.getByRole("button", { name: "上一页" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();
  });
});
