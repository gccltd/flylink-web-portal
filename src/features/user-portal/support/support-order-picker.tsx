import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ReceiptText, Search, X } from "lucide-react";
import {
  supportRelatedOrderStatusLabel,
  type SupportOrderClients,
  type SupportRelatedOrderSelection,
} from "./support-order-types";
import type { PortalSupportRelatedOrderKind } from "./support-client";

// Related-order picker for the support ticket form. Orders come from the
// same real interfaces the wallet/orders pages use (commerce orders +
// recharge orders); nothing is fabricated and only the signed-in
// account's own orders can ever appear (both list endpoints are
// account-scoped, and the Worker re-verifies ownership at create).
// Loading is on demand: the first open fetches, later opens reuse the
// cache, and concurrent opens share one in-flight request per source.

type PickerOrder = SupportRelatedOrderSelection;

const PAGE_SIZE = 20;

function formatTime(iso: string, zh: boolean): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).format(date);
}

type Props = SupportOrderClients & {
  locale: "zh" | "en";
  open: boolean;
  selected: SupportRelatedOrderSelection | null;
  onSelect: (order: SupportRelatedOrderSelection) => void;
  onClose: () => void;
};

export function SupportOrderPicker({
  locale,
  open,
  selected,
  onSelect,
  onClose,
  commerceClient = null,
  rechargeClient = null,
  sessionRef = null,
}: Props) {
  const zh = locale === "zh";
  const [orders, setOrders] = useState<PickerOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [commerceCursor, setCommerceCursor] = useState<{
    afterCreatedAt: string;
    afterOrderRef: string;
  } | null>(null);
  const [commerceHasMore, setCommerceHasMore] = useState(false);
  const flightRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback((cursor: { afterCreatedAt: string; afterOrderRef: string } | null) => {
    if (flightRef.current) return flightRef.current;
    if (!sessionRef || (!commerceClient && !rechargeClient)) {
      setFailed(true);
      setLoaded(true);
      return Promise.resolve();
    }
    setLoading(true);
    const flight = (async () => {
      try {
        const jobs: Array<Promise<PickerOrder[]>> = [];
        if (commerceClient) {
          jobs.push(commerceClient.listOrders(
            cursor
              ? { sessionRef, limit: PAGE_SIZE, ...cursor }
              : { sessionRef, limit: PAGE_SIZE },
          ).then((page) => {
            if (mountedRef.current) {
              setCommerceCursor(page.nextCursor);
              setCommerceHasMore(Boolean(page.nextCursor));
            }
            return page.orders.map((order): PickerOrder => ({
              id: order.orderRef,
              kind: "commerce",
              label: zh ? order.offer.title.zh : order.offer.title.en,
              status: order.paymentStatus,
              amountLabel: `${order.amountUnits} Coins`,
              createdAt: order.createdAt,
            }));
          }));
        }
        if (rechargeClient && !cursor) {
          // Recharge list has no cursor; it loads once with page one.
          jobs.push(rechargeClient.listOrders({ sessionRef }).then((rows) =>
            rows.map((order): PickerOrder => ({
              id: order.orderRef,
              kind: "recharge",
              label: zh ? "Coins 充值订单" : "Coins recharge order",
              status: order.status,
              amountLabel: `${(order.amountMinor / 10 ** order.currencyExponent).toFixed(order.currencyExponent)} ${order.currency}`,
              createdAt: order.createdAt,
            }))));
        }
        const settled = await Promise.allSettled(jobs);
        if (!mountedRef.current) return;
        const fresh = settled.flatMap((result) =>
          result.status === "fulfilled" ? result.value : []);
        if (fresh.length === 0 && settled.every((result) => result.status === "rejected")) {
          setFailed(true);
        } else {
          setFailed(false);
          setOrders((current) => {
            const byKey = new Map(current.map((order) => [`${order.kind}:${order.id}`, order]));
            for (const order of fresh) byKey.set(`${order.kind}:${order.id}`, order);
            return [...byKey.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          });
        }
        setLoaded(true);
      } finally {
        flightRef.current = null;
        if (mountedRef.current) setLoading(false);
      }
    })();
    flightRef.current = flight;
    return flight;
  }, [commerceClient, rechargeClient, sessionRef, zh]);

  // On-demand first load; reopening reuses the cache (no refetch).
  useEffect(() => {
    if (open && !loaded) void load(null);
  }, [open, loaded, load]);

  const statuses = useMemo(
    () => [...new Set(orders.map((order) => `${order.kind}:${order.status}`))],
    [orders],
  );
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter && `${order.kind}:${order.status}` !== statusFilter) return false;
      if (!needle) return true;
      return [order.id, order.label, order.status,
        supportRelatedOrderStatusLabel(order.kind, order.status, zh)]
        .join(" ").toLowerCase().includes(needle);
    });
  }, [orders, query, statusFilter, zh]);
  const visible = filtered.slice(0, visibleCount);

  if (!open) return null;
  return (
    <div
      className="portal-support-picker"
      role="dialog"
      aria-modal="false"
      aria-label={zh ? "选择关联订单" : "Choose a related order"}
    >
      <div className="portal-support-picker__head">
        <h3><ReceiptText aria-hidden="true" />{zh ? "选择关联订单" : "Choose a related order"}</h3>
        <button
          type="button"
          className="portal-support-picker__close"
          aria-label={zh ? "关闭订单选择" : "Close order picker"}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="portal-support-picker__tools">
        <label className="portal-support-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setVisibleCount(PAGE_SIZE); }}
            placeholder={zh ? "搜索订单号或名称" : "Search by order number or name"}
            aria-label={zh ? "搜索订单" : "Search orders"}
          />
        </label>
        <label className="portal-support-filter">
          <span>{zh ? "状态" : "Status"}</span>
          <select
            aria-label={zh ? "订单状态筛选" : "Filter orders by status"}
            value={statusFilter}
            onChange={(event) => { setStatusFilter(event.target.value); setVisibleCount(PAGE_SIZE); }}
          >
            <option value="">{zh ? "全部状态" : "All statuses"}</option>
            {statuses.map((value) => {
              const [kind, status] = value.split(":") as [PortalSupportRelatedOrderKind, string];
              return (
                <option key={value} value={value}>
                  {kind === "commerce"
                    ? (zh ? "套餐订单" : "Plan order")
                    : (zh ? "充值订单" : "Recharge order")}
                  {" · "}
                  {supportRelatedOrderStatusLabel(kind, status, zh)}
                </option>
              );
            })}
          </select>
        </label>
      </div>
      {loading && orders.length === 0 ? (
        <p className="portal-ticket-notice" role="status">{zh ? "正在加载订单…" : "Loading orders…"}</p>
      ) : null}
      {failed && orders.length === 0 ? (
        <p className="portal-ticket-notice portal-ticket-notice--error" role="alert">
          {zh ? "订单加载失败，请稍后重试；也可以不关联订单直接提交工单。" : "Orders failed to load. Retry later, or submit without a linked order."}
          {" "}
          <button
            type="button"
            className="portal-support-link-btn"
            onClick={() => { setLoaded(false); void load(null); }}
          >
            {zh ? "重试" : "Retry"}
          </button>
        </p>
      ) : null}
      {loaded && !failed && filtered.length === 0 ? (
        <p className="portal-ticket-notice" role="status">
          {orders.length === 0
            ? (zh ? "暂无可关联的订单。可以不关联订单直接提交工单。" : "No orders to link yet. You can submit without one.")
            : (zh ? "没有符合搜索或筛选条件的订单。" : "No orders match the search or filter.")}
        </p>
      ) : null}
      {visible.length > 0 ? (
        <ul className="portal-support-picker__list">
          {visible.map((order) => {
            const isSelected = selected?.id === order.id && selected?.kind === order.kind;
            return (
              <li key={`${order.kind}:${order.id}`}>
                <button
                  type="button"
                  className="portal-support-picker__item"
                  data-selected={isSelected || undefined}
                  aria-pressed={isSelected}
                  onClick={() => onSelect(order)}
                >
                  <span className="portal-support-picker__item-main">
                    <strong>{order.label}</strong>
                    <small>{order.id}</small>
                  </span>
                  <span className="portal-support-picker__item-meta">
                    <span>{supportRelatedOrderStatusLabel(order.kind, order.status, zh)}</span>
                    <span>{order.amountLabel}</span>
                    <time dateTime={order.createdAt}>{formatTime(order.createdAt, zh)}</time>
                  </span>
                  {isSelected ? <Check aria-hidden="true" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="portal-support-picker__foot">
        {visibleCount < filtered.length ? (
          <button
            type="button"
            className="portal-ticket-btn portal-ticket-btn--secondary"
            onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
          >
            {zh ? "显示更多" : "Show more"}
          </button>
        ) : null}
        {commerceHasMore ? (
          <button
            type="button"
            className="portal-ticket-btn portal-ticket-btn--secondary"
            disabled={loading}
            onClick={() => void load(commerceCursor)}
          >
            {loading ? (zh ? "加载中…" : "Loading…") : (zh ? "加载更早的套餐订单" : "Load earlier plan orders")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
