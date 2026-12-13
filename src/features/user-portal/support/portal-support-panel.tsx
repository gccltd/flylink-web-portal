import { useCallback, useEffect, useRef, useState, type ComponentType, type FormEvent, type SVGProps } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  CircleHelp,
  CloudUpload,
  Eraser,
  LifeBuoy,
  MessagesSquare,
  MonitorSmartphone,
  ReceiptText,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Wallet,
  Zap,
} from "lucide-react";
import { createSecurePortalSetupIdempotencyKey } from "../secure-idempotency-key";
import type { PortalSupportCategory } from "../user-portal-types";
import {
  AndroidPlatformIcon,
  ApplePlatformIcon,
  WindowsPlatformIcon,
} from "../platform-icons";
import {
  foldSupportMessage,
  isValidSupportContactEmail,
  isValidSupportMessage,
  isValidSupportTitle,
  PortalSupportClientError,
  SUPPORT_CATEGORIES,
  SUPPORT_PLATFORMS,
  SUPPORT_STATUSES,
  SUPPORT_URGENCIES,
  type PortalSupportClient,
  type PortalSupportDetail,
  type PortalSupportErrorCode,
  type PortalSupportPlatform,
  type PortalSupportStatus,
  type PortalSupportTicket,
  type PortalSupportUrgency,
} from "./support-client";
import {
  SUPPORT_FAQ_ENTRIES,
  type PortalSupportNavigateView,
} from "./support-faq";
import { SupportOrderPicker } from "./support-order-picker";
import {
  supportRelatedOrderStatusLabel,
  type SupportOrderClients,
  type SupportRelatedOrderSelection,
} from "./support-order-types";
import {
  supportCategoryLabel,
  supportPlatformLabel,
  supportStatusLabel,
  supportUrgencyLabel,
} from "./support-labels";

export type { PortalSupportNavigateView } from "./support-faq";
export type { SupportRelatedOrderSelection } from "./support-order-types";

/** One-shot prefill applied when the popup is summoned with intent. */
export type PortalSupportPrefill = {
  seq: number;
  tab?: "submit" | "tickets" | "faq";
  category?: PortalSupportCategory;
  relatedOrder?: SupportRelatedOrderSelection | null;
  ticketId?: string | null;
};

type Props = {
  locale: "zh" | "en";
  supportClient?: PortalSupportClient | null;
  sessionRef?: string | null;
  sessionGeneration?: number;
  onSessionInvalid?: () => void;
  /** Ticket to open on mount / when it changes (notification deep link). */
  initialTicketId?: string | null;
  /** Detail polling cadence; tests may shorten it. */
  pollIntervalMs?: number;
  /** Signed-in email used to prefill the contact email field. */
  contactEmail?: string | null;
  /** Jump to a real portal view (guide / marketplace / orders / wallet). */
  onNavigate?: (view: PortalSupportNavigateView) => void;
  /** "page" = standalone view; "popup" = global support dialog body. */
  variant?: "page" | "popup";
  /** Real order clients for the related-order picker (on-demand). */
  orderClients?: SupportOrderClients;
  /** Summon intent (guide category / order detail / notification). */
  prefill?: PortalSupportPrefill | null;
};

type Failure = { code: PortalSupportErrorCode; retryAfterSeconds: number | null };
type SupportTab = "submit" | "tickets" | "faq";
type ListFilters = {
  status: PortalSupportStatus | "";
  category: PortalSupportCategory | "";
  q: string;
};

const LIST_LIMIT = 20;
const DETAIL_LIMIT = 100;
const DEFAULT_POLL_MS = 15_000;

function formatTime(iso: string, zh: boolean): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).format(date);
}

function failureOf(error: unknown): Failure {
  if (error instanceof PortalSupportClientError) {
    return { code: error.code, retryAfterSeconds: error.retryAfterSeconds };
  }
  return { code: "request_failed", retryAfterSeconds: null };
}

function failureCopy(failure: Failure, zh: boolean): string {
  return {
    related_order_not_found: zh
      ? "关联的订单不存在或不属于当前账户，请取消关联或重新选择订单后再提交。"
      : "The linked order does not exist for this account. Unlink it or choose another order, then retry.",
    invalid_input: zh
      ? "内容不符合要求：标题需为 6–100 字，问题描述需为 6–1200 字，联系邮箱需为有效邮箱格式，请检查后重试。"
      : "Check the content: title 6–100 characters, description 6–1200 characters, and a valid contact email.",
    not_found: zh
      ? "工单不存在或已不可见，请返回列表刷新。"
      : "This ticket does not exist or is no longer visible. Go back and refresh.",
    state_conflict: zh
      ? "当前状态下不能继续回复（如已关闭且超过可重开期限）。如仍需帮助，请新建工单。"
      : "Replies are not accepted in the current state (for example, closed past the reopen window). Please open a new ticket if you still need help.",
    rate_limited: zh
      ? `提交过于频繁，请${failure.retryAfterSeconds ? `约 ${failure.retryAfterSeconds} 秒后` : "稍后"}再试。`
      : `Too many submissions. Try again ${failure.retryAfterSeconds ? `in about ${failure.retryAfterSeconds} seconds` : "later"}.`,
    not_enabled: zh
      ? "支持中心工单暂未启用或暂时不可用，请稍后再试。"
      : "Support tickets are not enabled yet or are temporarily unavailable. Try again later.",
    invalid_session: zh
      ? "登录状态已失效，请重新登录后再试。"
      : "Your session has expired. Sign in again and retry.",
    request_failed: zh
      ? "请求失败，请稍后重试。"
      : "The request failed. Try again later.",
    request_aborted: "",
  }[failure.code];
}

const PLATFORM_ICONS: Record<PortalSupportPlatform, ComponentType<SVGProps<SVGSVGElement>>> = {
  windows: WindowsPlatformIcon,
  macos: ApplePlatformIcon,
  android: AndroidPlatformIcon,
  ios: ApplePlatformIcon,
  other: MonitorSmartphone,
};

// Session-generation key isolates state (and in-flight work) per login,
// like the gift card and referral panels.
export function PortalSupportPanel(props: Props) {
  return (
    <PortalSupportContent
      key={`${props.sessionGeneration ?? 0}:${props.sessionRef ?? "none"}`}
      {...props}
    />
  );
}

function PortalSupportContent({
  locale,
  supportClient = null,
  sessionRef = null,
  onSessionInvalid,
  initialTicketId = null,
  pollIntervalMs = DEFAULT_POLL_MS,
  contactEmail: prefillEmail = null,
  onNavigate,
  variant = "page",
  orderClients,
  prefill = null,
}: Props) {
  const popup = variant === "popup";
  const zh = locale === "zh";
  const unavailable = !supportClient || !sessionRef;

  const [tab, setTab] = useState<SupportTab>("submit");
  const [category, setCategory] = useState<PortalSupportCategory>("client_import");
  const [platform, setPlatform] = useState<PortalSupportPlatform | null>(null);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [urgency, setUrgency] = useState<PortalSupportUrgency>("general");
  const [contactEmail, setContactEmail] = useState(prefillEmail ?? "");
  const [relatedOrder, setRelatedOrder] = useState<SupportRelatedOrderSelection | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createFailure, setCreateFailure] = useState<Failure | null>(null);
  const [createNotice, setCreateNotice] = useState("");

  const [tickets, setTickets] = useState<PortalSupportTicket[]>([]);
  const [listCursor, setListCursor] = useState<string | null>(null);
  const [listHasNext, setListHasNext] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [listFailure, setListFailure] = useState<Failure | null>(null);
  const [listLoaded, setListLoaded] = useState(false);
  const [filters, setFilters] = useState<ListFilters>({ status: "", category: "", q: "" });
  const [searchInput, setSearchInput] = useState("");
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const [detail, setDetail] = useState<PortalSupportDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailFailure, setDetailFailure] = useState<Failure | null>(null);
  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);
  const [replyFailure, setReplyFailure] = useState<Failure | null>(null);

  const invalidSession = useRef(onSessionInvalid);
  useEffect(() => { invalidSession.current = onSessionInvalid; }, [onSessionInvalid]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // One idempotency key per draft: a retry of the same draft replays on
  // the server instead of creating a duplicate; editing the draft (or a
  // success) mints a fresh key for the next submission.
  const createKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const replyKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const detailId = detail?.request.id ?? null;
  const detailIdRef = useRef<string | null>(null);
  useEffect(() => { detailIdRef.current = detailId; }, [detailId]);

  const noteFailure = useCallback((failure: Failure) => {
    if (failure.code === "invalid_session") invalidSession.current?.();
  }, []);

  const listFlight = useRef<Promise<void> | null>(null);
  const loadList = useCallback((cursor: string | null, nextFilters?: ListFilters) => {
    // Request de-duplication: concurrent identical first-page loads
    // (popup open + tab switch + notification refresh) share one
    // flight instead of stacking duplicate list requests.
    if (!cursor && !nextFilters && listFlight.current) return listFlight.current;
    const flight = (async () => {
    if (!supportClient || !sessionRef) return;
    const active = nextFilters ?? filtersRef.current;
    setListLoading(true);
    try {
      const page = await supportClient.list({
        sessionRef,
        limit: LIST_LIMIT,
        cursor,
        ...(active.status ? { status: active.status } : {}),
        ...(active.category ? { category: active.category } : {}),
        ...(active.q.trim() ? { q: active.q.trim() } : {}),
      });
      if (!mounted.current) return;
      setTickets((current) => {
        if (!cursor) return page.items;
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setListCursor(page.nextCursor);
      setListHasNext(page.hasNext);
      setListFailure(null);
      setListLoaded(true);
    } catch (error) {
      if (!mounted.current) return;
      const failure = failureOf(error);
      if (failure.code !== "request_aborted") {
        setListFailure(failure);
        noteFailure(failure);
      }
    } finally {
      if (mounted.current) setListLoading(false);
    }
    })();
    if (!cursor && !nextFilters) {
      listFlight.current = flight;
      void flight.finally(() => {
        if (listFlight.current === flight) listFlight.current = null;
      });
    }
    return flight;
  }, [supportClient, sessionRef, noteFailure]);

  useEffect(() => {
    if (!unavailable) void loadList(null);
    // Initial load only; filter changes reload explicitly below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unavailable]);

  // Debounced search: typing reloads the first page with q, clearing
  // restores the unfiltered list.
  const searchApplied = useRef("");
  useEffect(() => {
    if (unavailable) return;
    const timer = window.setTimeout(() => {
      const q = searchInput.trim();
      if (searchApplied.current === q) return;
      searchApplied.current = q;
      const next = { ...filtersRef.current, q };
      setFilters(next);
      void loadList(null, next);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [searchInput, unavailable, loadList]);

  const loadDetail = useCallback(async (ticketId: string, silent: boolean) => {
    if (!supportClient || !sessionRef) return;
    if (!silent) setDetailLoading(true);
    try {
      const next = await supportClient.detail({ sessionRef, ticketId, limit: DETAIL_LIMIT });
      if (!mounted.current || detailIdRef.current !== ticketId) return;
      setDetail((current) => {
        if (!current || current.request.id !== ticketId) return next;
        const byId = new Map(current.messages.map((item) => [item.id, item]));
        for (const item of next.messages) byId.set(item.id, item);
        const messages = [...byId.values()].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
        return { ...next, messages };
      });
      setDetailFailure(null);
    } catch (error) {
      if (!mounted.current || detailIdRef.current !== ticketId) return;
      const failure = failureOf(error);
      if (failure.code !== "request_aborted" && !silent) {
        setDetailFailure(failure);
        noteFailure(failure);
      }
    } finally {
      if (mounted.current && !silent) setDetailLoading(false);
    }
  }, [supportClient, sessionRef, noteFailure]);

  // Detail polling: silent refresh while a ticket is open and the tab
  // is visible, so agent replies appear without a manual reload.
  useEffect(() => {
    if (!detailId || unavailable) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadDetail(detailId, true);
    }, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [detailId, unavailable, loadDetail, pollIntervalMs]);

  // Notification deep link: open the ticket the bell pointed at. The
  // ref guards against re-opening (and wiping a reply draft) on
  // unrelated re-renders with the same id.
  const initialTicketOpened = useRef<string | null>(null);
  useEffect(() => {
    if (!initialTicketId || unavailable) return;
    if (initialTicketOpened.current === initialTicketId) return;
    initialTicketOpened.current = initialTicketId;
    openTicket(initialTicketId);
    // openTicket is recreated per render; the ref above is the guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTicketId, unavailable]);

  // Summon prefill: applied once per seq so closing/reopening the
  // popup without new intent restores the draft untouched.
  const prefillApplied = useRef(0);
  useEffect(() => {
    if (!prefill || prefillApplied.current === prefill.seq) return;
    prefillApplied.current = prefill.seq;
    if (prefill.category) setCategory(prefill.category);
    if (prefill.relatedOrder !== undefined) setRelatedOrder(prefill.relatedOrder);
    if (prefill.ticketId) {
      openTicket(prefill.ticketId);
    } else if (prefill.tab) {
      detailIdRef.current = null;
      setDetail(null);
      setDetailFailure(null);
      setTab(prefill.tab);
    }
    // openTicket is recreated per render; seq is the guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  function openTicket(ticketId: string) {
    detailIdRef.current = ticketId;
    setTab("tickets");
    setDetail(null);
    setDetailFailure(null);
    setReply("");
    setReplyFailure(null);
    replyKey.current = null;
    void loadDetail(ticketId, false);
  }

  function closeTicket() {
    detailIdRef.current = null;
    setDetail(null);
    setDetailFailure(null);
    setReply("");
    setReplyFailure(null);
    setTab("tickets");
    void loadList(null);
  }

  function clearForm() {
    setCategory("client_import");
    setPlatform(null);
    setTitle("");
    setMessage("");
    setUrgency("general");
    setContactEmail(prefillEmail ?? "");
    setRelatedOrder(null);
    setPickerOpen(false);
    setCreateFailure(null);
    createKey.current = null;
  }

  const titleLength = [...foldSupportMessage(title)].length;
  const messageLength = [...foldSupportMessage(message)].length;
  const replyLength = [...foldSupportMessage(reply)].length;
  const emailValid = contactEmail.trim() === "" || isValidSupportContactEmail(contactEmail.trim());
  const canSubmit = !creating && !unavailable
    && isValidSupportTitle(title) && isValidSupportMessage(message) && emailValid;

  async function submitCreate(event: FormEvent) {
    event.preventDefault();
    if (!supportClient || !sessionRef || !canSubmit) return;
    const foldedTitle = foldSupportMessage(title);
    const folded = foldSupportMessage(message);
    const email = contactEmail.trim();
    const fingerprint = [category, platform ?? "", foldedTitle, folded, urgency, email,
      relatedOrder ? `${relatedOrder.kind}:${relatedOrder.id}` : ""].join("\n");
    if (createKey.current?.fingerprint !== fingerprint) {
      createKey.current = {
        fingerprint,
        key: `support-${createSecurePortalSetupIdempotencyKey()}`,
      };
    }
    setCreating(true);
    setCreateFailure(null);
    setCreateNotice("");
    try {
      const result = await supportClient.create({
        sessionRef,
        category,
        message: folded,
        clientTarget: "clash",
        title: foldedTitle,
        ...(platform ? { platform } : {}),
        urgency,
        ...(email ? { contactEmail: email } : {}),
        ...(relatedOrder
          ? { relatedOrderId: relatedOrder.id, relatedOrderKind: relatedOrder.kind }
          : {}),
        idempotencyKey: createKey.current.key,
      });
      if (!mounted.current) return;
      createKey.current = null;
      setTitle("");
      setMessage("");
      setPlatform(null);
      setUrgency("general");
      setRelatedOrder(null);
      setPickerOpen(false);
      setCreateNotice(zh
        ? `工单已提交，编号 ${result.request.id}。客服回复会显示在工单详情里，进度也可在通知中心查看。`
        : `Ticket submitted: ${result.request.id}. Replies appear in the ticket detail and the notification center.`);
      await loadList(null);
      openTicket(result.request.id);
    } catch (error) {
      if (!mounted.current) return;
      const failure = failureOf(error);
      if (failure.code !== "request_aborted") {
        setCreateFailure(failure);
        noteFailure(failure);
      }
    } finally {
      if (mounted.current) setCreating(false);
    }
  }

  async function submitReply(event: FormEvent) {
    event.preventDefault();
    if (!supportClient || !sessionRef || !detail || replying
        || !isValidSupportMessage(reply)) return;
    const ticketId = detail.request.id;
    const folded = foldSupportMessage(reply);
    const fingerprint = `${ticketId}\n${folded}`;
    if (replyKey.current?.fingerprint !== fingerprint) {
      replyKey.current = {
        fingerprint,
        key: `support-${createSecurePortalSetupIdempotencyKey()}`,
      };
    }
    setReplying(true);
    setReplyFailure(null);
    try {
      const result = await supportClient.reply({
        sessionRef,
        ticketId,
        message: folded,
        idempotencyKey: replyKey.current.key,
      });
      if (!mounted.current) return;
      replyKey.current = null;
      setReply("");
      setDetail((current) => {
        if (!current || current.request.id !== ticketId) return current;
        const messages = current.messages.some((item) => item.id === result.message.id)
          ? current.messages
          : [...current.messages, result.message];
        return {
          ...current,
          messages,
          request: {
            ...current.request,
            status: result.request.status,
            updatedAt: result.request.updatedAt,
          },
        };
      });
      void loadDetail(ticketId, true);
    } catch (error) {
      if (!mounted.current) return;
      const failure = failureOf(error);
      if (failure.code !== "request_aborted") {
        setReplyFailure(failure);
        noteFailure(failure);
      }
    } finally {
      if (mounted.current) setReplying(false);
    }
  }

  function applyFilters(next: ListFilters) {
    setFilters(next);
    void loadList(null, next);
  }

  const detailOpen = Boolean(detail || detailLoading || detailFailure);
  const tabs: Array<{ id: SupportTab; label: string }> = [
    { id: "submit", label: zh ? "提交工单" : "Submit ticket" },
    { id: "tickets", label: zh ? "我的工单" : "My tickets" },
    { id: "faq", label: zh ? "常见问题" : "FAQ" },
  ];

  const ticketTable = (idPrefix: string) => (
    <section className="portal-support-table-card" aria-label={zh ? "我的工单" : "My tickets"}>
      <div className="portal-support-table-card__head">
        <h3>{zh ? "我的工单" : "My tickets"}</h3>
        <button
          type="button"
          className="portal-ticket-btn portal-ticket-btn--secondary"
          disabled={listLoading || unavailable}
          onClick={() => void loadList(null)}
        >
          <RefreshCw aria-hidden="true" className={listLoading ? "portal-support-spin" : undefined} />
          {listLoading ? (zh ? "刷新中…" : "Refreshing…") : (zh ? "刷新" : "Refresh")}
        </button>
      </div>
      <div className="portal-support-toolbar">
        <label className="portal-support-search" htmlFor={`${idPrefix}-search`}>
          <Search aria-hidden="true" />
          <input
            id={`${idPrefix}-search`}
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder={zh ? "搜索编号或标题" : "Search by number or title"}
            aria-label={zh ? "搜索工单" : "Search tickets"}
          />
        </label>
        <label className="portal-support-filter" htmlFor={`${idPrefix}-category`}>
          <span>{zh ? "类型" : "Type"}</span>
          <select
            id={`${idPrefix}-category`}
            aria-label={zh ? "类型筛选" : "Filter by type"}
            value={filters.category}
            onChange={(event) => applyFilters({
              ...filtersRef.current,
              category: event.target.value as ListFilters["category"],
            })}
          >
            <option value="">{zh ? "全部类型" : "All types"}</option>
            {SUPPORT_CATEGORIES.map((item) => (
              <option key={item} value={item}>{supportCategoryLabel(item, zh)}</option>
            ))}
          </select>
        </label>
        <label className="portal-support-filter" htmlFor={`${idPrefix}-status`}>
          <span>{zh ? "状态" : "Status"}</span>
          <select
            id={`${idPrefix}-status`}
            aria-label={zh ? "状态筛选" : "Filter by status"}
            value={filters.status}
            onChange={(event) => applyFilters({
              ...filtersRef.current,
              status: event.target.value as ListFilters["status"],
            })}
          >
            <option value="">{zh ? "全部状态" : "All statuses"}</option>
            {SUPPORT_STATUSES.map((item) => (
              <option key={item} value={item}>{supportStatusLabel(item, zh)}</option>
            ))}
          </select>
        </label>
      </div>
      {listFailure ? (
        <p className="portal-ticket-notice portal-ticket-notice--error" role="alert">
          {failureCopy(listFailure, zh)}
        </p>
      ) : null}
      {listLoading && tickets.length === 0 ? (
        <p className="portal-ticket-notice" role="status">{zh ? "正在加载工单…" : "Loading tickets…"}</p>
      ) : null}
      {listLoaded && tickets.length === 0 && !listFailure ? (
        <p className="portal-ticket-notice" role="status">
          {filters.q || filters.category || filters.status
            ? (zh ? "没有符合筛选条件的工单，换个关键词或清除筛选再试。" : "No tickets match the current filters.")
            : (zh ? "暂无工单。遇到问题时在上方提交，客服会在这里回复。" : "No tickets yet. Submit one above and replies will appear here.")}
        </p>
      ) : null}
      {tickets.length > 0 ? (
        <div className="portal-support-table-wrap">
          <table className="portal-support-table">
            <thead>
              <tr>
                <th scope="col">{zh ? "编号" : "Number"}</th>
                <th scope="col">{zh ? "标题" : "Title"}</th>
                <th scope="col">{zh ? "类型" : "Type"}</th>
                <th scope="col">{zh ? "状态" : "Status"}</th>
                <th scope="col">{zh ? "更新时间" : "Updated"}</th>
                <th scope="col">{zh ? "操作" : "Actions"}</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((ticket) => (
                <tr key={ticket.id}>
                  <td data-label={zh ? "编号" : "Number"} className="portal-support-table__id">{ticket.id}</td>
                  <td data-label={zh ? "标题" : "Title"} className="portal-support-table__title">
                    <span title={ticket.title ?? undefined}>
                      {ticket.title ?? supportCategoryLabel(ticket.category, zh)}
                    </span>
                    {ticket.relatedOrderId ? (
                      <small className="portal-support-table__related">
                        {zh ? "关联订单" : "Order"} {ticket.relatedOrderId}
                      </small>
                    ) : null}
                  </td>
                  <td data-label={zh ? "类型" : "Type"}>{supportCategoryLabel(ticket.category, zh)}</td>
                  <td data-label={zh ? "状态" : "Status"}>
                    <span className="portal-ticket-status" data-status={ticket.status}>
                      {supportStatusLabel(ticket.status, zh)}
                    </span>
                  </td>
                  <td data-label={zh ? "更新时间" : "Updated"}>{formatTime(ticket.updatedAt, zh)}</td>
                  <td data-label={zh ? "操作" : "Actions"}>
                    <span className="portal-support-table__actions">
                      <button
                        type="button"
                        className="portal-support-link-btn"
                        onClick={() => openTicket(ticket.id)}
                      >
                        {zh ? "查看详情" : "View"}
                      </button>
                      {ticket.status === "WAITING_USER" ? (
                        <button
                          type="button"
                          className="portal-support-link-btn"
                          onClick={() => openTicket(ticket.id)}
                        >
                          {zh ? "补充信息" : "Add info"}
                        </button>
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {listHasNext ? (
        <button
          type="button"
          className="portal-ticket-btn portal-ticket-btn--secondary"
          disabled={listLoading}
          onClick={() => void loadList(listCursor)}
        >
          {zh ? "加载更多" : "Load more"}
        </button>
      ) : null}
    </section>
  );

  const faqList = (compact: boolean) => (
    <ul className="portal-support-faq">
      {(compact ? SUPPORT_FAQ_ENTRIES.slice(0, 4) : SUPPORT_FAQ_ENTRIES).map((entry) => (
        <li key={entry.questionZh}>
          <details>
            <summary>
              <span>{zh ? entry.questionZh : entry.questionEn}</span>
              <ChevronDown aria-hidden="true" />
            </summary>
            <p>{zh ? entry.answerZh : entry.answerEn}</p>
            {entry.linkView && onNavigate ? (
              <button
                type="button"
                className="portal-support-link-btn"
                onClick={() => onNavigate(entry.linkView!)}
              >
                {zh ? entry.linkZh : entry.linkEn}
              </button>
            ) : null}
          </details>
        </li>
      ))}
    </ul>
  );

  const sideCards = (
    <aside className="portal-support-side" aria-label={zh ? "支持信息" : "Support information"}>
      <section className="portal-support-side-card">
        <h3><CircleHelp aria-hidden="true" />{zh ? "常见问题" : "FAQ"}</h3>
        {faqList(true)}
        <button
          type="button"
          className="portal-support-link-btn"
          onClick={() => setTab("faq")}
        >
          {zh ? "查看全部常见问题" : "View all FAQs"}
        </button>
      </section>
      <section className="portal-support-side-card">
        <h3><MessagesSquare aria-hidden="true" />{zh ? "其他联系方式" : "Other ways to reach us"}</h3>
        <p>
          {zh
            ? "在线客服即站内工单：在本页提交工单后，客服回复会显示在工单详情里，进度也可在通知中心查看。"
            : "Online support is the ticket system on this page: replies appear in the ticket detail and the notification center."}
        </p>
        <button
          type="button"
          className="portal-support-link-btn"
          onClick={() => setTab("submit")}
        >
          {zh ? "提交新工单" : "Submit a new ticket"}
        </button>
        {onNavigate ? (
          <div className="portal-support-side-links">
            <button type="button" className="portal-support-link-btn" onClick={() => onNavigate("start")}>
              <BookOpen aria-hidden="true" />{zh ? "指导中心" : "Guide center"}
            </button>
            <button type="button" className="portal-support-link-btn" onClick={() => onNavigate("marketplace")}>
              <ShoppingBag aria-hidden="true" />{zh ? "套餐商城" : "Marketplace"}
            </button>
            <button type="button" className="portal-support-link-btn" onClick={() => onNavigate("wallet")}>
              <Wallet aria-hidden="true" />{zh ? "钱包余额" : "Wallet"}
            </button>
          </div>
        ) : null}
      </section>
      <section className="portal-support-side-card">
        <h3><ShieldCheck aria-hidden="true" />{zh ? "服务承诺" : "Our commitment"}</h3>
        <ul className="portal-support-commitments">
          <li>
            <Zap aria-hidden="true" />
            <span>
              <strong>{zh ? "快速响应" : "Fast response"}</strong>
              <small>{zh ? "提交后可在「我的工单」随时查看处理状态与客服回复。" : "Track status and replies any time under My tickets."}</small>
            </span>
          </li>
          <li>
            <ShieldCheck aria-hidden="true" />
            <span>
              <strong>{zh ? "专业支持" : "Expert support"}</strong>
              <small>{zh ? "状态变为「已回复」时补充信息，工单会继续处理；请勿发送密码或订阅原始链接。" : "When a ticket is Replied, add the requested info to keep it moving; never send passwords or raw subscription links."}</small>
            </span>
          </li>
          <li>
            <Sparkles aria-hidden="true" />
            <span>
              <strong>{zh ? "持续优化" : "Continuous improvement"}</strong>
              <small>{zh ? "工单关闭后 30 天内回复可重新打开；你的反馈会帮助我们改进产品与指南。" : "A reply within 30 days can reopen a closed ticket; your feedback helps improve the product and guide."}</small>
            </span>
          </li>
        </ul>
      </section>
    </aside>
  );

  const submitForm = (
    <form className="portal-support-form-card" onSubmit={submitCreate} aria-label={zh ? "提交工单" : "Submit ticket"}>
      <label className="portal-ticket-field" htmlFor="portal-ticket-category">
        <span>{zh ? "问题类型" : "Request type"}</span>
        <select
          id="portal-ticket-category"
          value={category}
          onChange={(event) => setCategory(event.target.value as PortalSupportCategory)}
        >
          {SUPPORT_CATEGORIES.map((item) => (
            <option key={item} value={item}>{supportCategoryLabel(item, zh)}</option>
          ))}
        </select>
      </label>

      <fieldset className="portal-support-fieldset">
        <legend>{zh ? "客户端平台" : "Client platform"}</legend>
        <div className="portal-support-platforms" role="group" aria-label={zh ? "客户端平台" : "Client platform"}>
          {SUPPORT_PLATFORMS.map((item) => {
            const Icon = PLATFORM_ICONS[item];
            const selected = platform === item;
            return (
              <button
                key={item}
                type="button"
                className="portal-support-platform"
                data-selected={selected || undefined}
                aria-pressed={selected}
                onClick={() => setPlatform(selected ? null : item)}
              >
                <Icon aria-hidden="true" />
                <span>{supportPlatformLabel(item, zh)}</span>
                {selected ? <Check aria-hidden="true" className="portal-support-platform__check" /> : null}
              </button>
            );
          })}
        </div>
      </fieldset>

      <label className="portal-ticket-field" htmlFor="portal-ticket-title">
        <span>{zh ? "问题标题" : "Title"}</span>
        <input
          id="portal-ticket-title"
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={200}
          placeholder={zh ? "用一句话概括问题（6–100 字）" : "Summarize the issue (6–100 characters)"}
          aria-describedby="portal-ticket-title-count"
        />
      </label>
      <div className="portal-support-count-row">
        <small className={titleLength > 0 && !isValidSupportTitle(title) ? "portal-support-count--invalid" : undefined}>
          {titleLength > 0 && titleLength < 6
            ? (zh ? "标题至少 6 字" : "Title needs at least 6 characters")
            : titleLength > 100
              ? (zh ? "标题最多 100 字" : "Title is at most 100 characters")
              : ""}
        </small>
        <small id="portal-ticket-title-count">{titleLength} / 100</small>
      </div>

      <label className="portal-ticket-field" htmlFor="portal-ticket-message">
        <span>{zh ? "问题描述" : "Description"}</span>
        <textarea
          id="portal-ticket-message"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          maxLength={2000}
          placeholder={zh
            ? "描述遇到的问题、客户端名称和操作步骤（6–1200 字）"
            : "Describe the issue, client name, and steps you tried (6–1200 characters)"}
          aria-describedby="portal-ticket-message-count"
        />
      </label>
      <div className="portal-support-count-row">
        <small className={messageLength > 0 && !isValidSupportMessage(message) ? "portal-support-count--invalid" : undefined}>
          {messageLength > 0 && messageLength < 6
            ? (zh ? "描述至少 6 字" : "Description needs at least 6 characters")
            : messageLength > 1200
              ? (zh ? "描述最多 1200 字" : "Description is at most 1200 characters")
              : ""}
        </small>
        <small id="portal-ticket-message-count">{messageLength} / 1200</small>
      </div>

      <div className="portal-support-related">
        <span className="portal-support-related__label">
          {zh ? "关联订单（可选）" : "Related order (optional)"}
        </span>
        {relatedOrder ? (
          <div className="portal-support-related__chip">
            <span>
              <strong>{relatedOrder.label}</strong>
              <small>
                {relatedOrder.id}
                {" · "}
                {supportRelatedOrderStatusLabel(relatedOrder.kind, relatedOrder.status, zh)}
                {" · "}
                {relatedOrder.amountLabel}
              </small>
            </span>
            <button
              type="button"
              className="portal-support-link-btn"
              onClick={() => setRelatedOrder(null)}
            >
              {zh ? "取消关联" : "Unlink"}
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="portal-ticket-btn portal-ticket-btn--secondary"
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((open) => !open)}
          >
            <ReceiptText aria-hidden="true" />
            {zh ? "选择订单" : "Choose an order"}
          </button>
        )}
        <SupportOrderPicker
          locale={locale}
          open={pickerOpen && !relatedOrder}
          selected={relatedOrder}
          commerceClient={orderClients?.commerceClient ?? null}
          rechargeClient={orderClients?.rechargeClient ?? null}
          sessionRef={orderClients?.sessionRef ?? sessionRef}
          onSelect={(order) => {
            setRelatedOrder(order);
            setPickerOpen(false);
            if (order.kind === "recharge" || order.kind === "commerce") {
              setCategory("subscription");
            }
          }}
          onClose={() => setPickerOpen(false)}
        />
      </div>

      <div className="portal-support-attachment" aria-disabled="true">
        <CloudUpload aria-hidden="true" />
        <span>
          <strong>{zh ? "附件上传即将支持" : "Attachments coming soon"}</strong>
          <small>{zh ? "暂时无法上传截图或日志，请先在问题描述中写明报错信息。" : "Screenshots and logs cannot be uploaded yet; include the error text in the description."}</small>
        </span>
      </div>

      <fieldset className="portal-support-fieldset">
        <legend>{zh ? "紧急程度" : "Urgency"}</legend>
        <div className="portal-support-urgencies" role="group" aria-label={zh ? "紧急程度" : "Urgency"}>
          {SUPPORT_URGENCIES.map((item) => (
            <button
              key={item}
              type="button"
              className="portal-support-urgency"
              data-urgency={item}
              data-selected={urgency === item || undefined}
              aria-pressed={urgency === item}
              onClick={() => setUrgency(item)}
            >
              {supportUrgencyLabel(item, zh)}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="portal-ticket-field" htmlFor="portal-ticket-contact-email">
        <span>{zh ? "联系邮箱" : "Contact email"}</span>
        <input
          id="portal-ticket-contact-email"
          type="email"
          value={contactEmail}
          onChange={(event) => setContactEmail(event.target.value)}
          maxLength={254}
          placeholder={zh ? "用于联系确认（可选）" : "For follow-up contact (optional)"}
          aria-invalid={!emailValid || undefined}
          aria-describedby="portal-ticket-contact-email-hint"
        />
      </label>
      <p id="portal-ticket-contact-email-hint" className="portal-support-hint">
        {!emailValid
          ? (zh ? "邮箱格式不正确，请检查后重试。" : "That email format looks invalid.")
          : (zh
            ? "已预填登录邮箱，可修改。工单进度可在本页与通知中心查看。"
            : "Prefilled with your sign-in email; you can change it. Track progress here and in the notification center.")}
      </p>

      {createFailure ? (
        <p className="portal-ticket-notice portal-ticket-notice--error" role="alert">
          {failureCopy(createFailure, zh)}
        </p>
      ) : null}

      <div className="portal-support-form-actions">
        <button
          type="button"
          className="portal-ticket-btn portal-ticket-btn--secondary"
          disabled={creating}
          onClick={clearForm}
        >
          <Eraser aria-hidden="true" />
          {popup
            ? (zh ? "取消并清空草稿" : "Cancel and clear draft")
            : (zh ? "清空" : "Clear")}
        </button>
        <button
          type="submit"
          className="portal-ticket-btn portal-ticket-btn--primary"
          disabled={!canSubmit}
        >
          <Send aria-hidden="true" />
          {creating ? (zh ? "提交中…" : "Submitting…") : (zh ? "提交工单" : "Submit ticket")}
        </button>
      </div>
    </form>
  );

  const detailView = detailOpen ? (
    <div className="portal-support-detail-card">
      <div className="portal-ticket-detail__bar">
        <button type="button" className="portal-ticket-btn portal-ticket-btn--secondary" onClick={closeTicket}>
          <ArrowLeft aria-hidden="true" />
          {zh ? "返回工单列表" : "Back to tickets"}
        </button>
        {detail ? (
          <button
            type="button"
            className="portal-ticket-btn portal-ticket-btn--secondary"
            onClick={() => void loadDetail(detail.request.id, false)}
          >
            <RefreshCw aria-hidden="true" />
            {zh ? "刷新" : "Refresh"}
          </button>
        ) : null}
      </div>
      {detailLoading && !detail ? (
        <p className="portal-ticket-notice" role="status">{zh ? "正在加载工单…" : "Loading ticket…"}</p>
      ) : null}
      {detailFailure ? (
        <p className="portal-ticket-notice portal-ticket-notice--error" role="alert">
          {failureCopy(detailFailure, zh)}
        </p>
      ) : null}
      {detail ? (() => {
        const request = detail.request;
        const firstUserIndex = detail.messages.findIndex((item) => item.authorRole === "user");
        const description = firstUserIndex >= 0 ? detail.messages[firstUserIndex] : null;
        const timeline = detail.messages.filter((_, index) => index !== firstUserIndex);
        const steps = zh
          ? ["已提交", "处理中", "已解决", "已关闭"]
          : ["Submitted", "In progress", "Resolved", "Closed"];
        const currentStep = {
          OPEN: 0, IN_PROGRESS: 1, WAITING_USER: 1, RESOLVED: 2, CLOSED: 3,
        }[request.status];
        return (
          <>
            <div className="portal-support-detail-head">
              <h3>{request.title ?? supportCategoryLabel(request.category, zh)}</h3>
              <span className="portal-ticket-status" data-status={request.status}>
                {supportStatusLabel(request.status, zh)}
              </span>
            </div>
            <dl className="portal-support-detail-grid">
              <div><dt>{zh ? "工单编号" : "Number"}</dt><dd>{request.id}</dd></div>
              <div><dt>{zh ? "问题类型" : "Type"}</dt><dd>{supportCategoryLabel(request.category, zh)}</dd></div>
              <div>
                <dt>{zh ? "客户端平台" : "Platform"}</dt>
                <dd>{request.platform ? supportPlatformLabel(request.platform, zh) : "—"}</dd>
              </div>
              <div><dt>{zh ? "紧急程度" : "Urgency"}</dt><dd>{supportUrgencyLabel(request.urgency, zh)}</dd></div>
              <div><dt>{zh ? "联系邮箱" : "Contact email"}</dt><dd>{request.contactEmail ?? "—"}</dd></div>
              <div><dt>{zh ? "提交时间" : "Submitted"}</dt><dd>{formatTime(request.submittedAt, zh)}</dd></div>
              <div><dt>{zh ? "更新时间" : "Updated"}</dt><dd>{formatTime(request.updatedAt, zh)}</dd></div>
              <div>
                <dt>{zh ? "最后回复" : "Last reply"}</dt>
                <dd>{request.lastMessageAt ? formatTime(request.lastMessageAt, zh) : "—"}</dd>
              </div>
            </dl>
            <ol className="portal-support-progress" aria-label={zh ? "处理进度" : "Progress"}>
              {steps.map((step, index) => (
                <li
                  key={step}
                  data-state={index < currentStep ? "done" : index === currentStep ? "current" : "todo"}
                  aria-current={index === currentStep ? "step" : undefined}
                >
                  <span aria-hidden="true">{index < currentStep ? <Check /> : index + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
            {request.status === "WAITING_USER" ? (
              <p className="portal-ticket-notice" role="status">
                {zh ? "客服已回复，请在下方补充信息，工单会继续处理。" : "Support has replied; add the requested information below to keep the ticket moving."}
              </p>
            ) : null}
            {description ? (
              <section className="portal-support-detail-section" aria-label={zh ? "问题描述" : "Description"}>
                <h4>{zh ? "问题描述" : "Description"}</h4>
                <p>{description.body}</p>
                <small>{formatTime(description.createdAt, zh)}</small>
              </section>
            ) : null}
            {request.relatedOrderId ? (
              <section className="portal-support-detail-section" aria-label={zh ? "关联订单" : "Related order"}>
                <h4>{zh ? "关联订单" : "Related order"}</h4>
                <p>
                  {request.relatedOrder
                    ? `${request.relatedOrder.id} · ${supportRelatedOrderStatusLabel(request.relatedOrder.kind, request.relatedOrder.status, zh)}`
                    : request.relatedOrderId}
                  {request.relatedOrder?.amountUnits !== undefined
                    ? ` · ${request.relatedOrder.amountUnits} Coins` : ""}
                  {request.relatedOrder?.amountMinor !== undefined
                    ? ` · ${(request.relatedOrder.amountMinor / 100).toFixed(2)} ${request.relatedOrder.currency ?? ""}` : ""}
                </p>
                {onNavigate ? (
                  <button
                    type="button"
                    className="portal-support-link-btn"
                    onClick={() => onNavigate("orders")}
                  >
                    {zh ? "在订单流水中查看" : "View in order history"}
                  </button>
                ) : null}
              </section>
            ) : null}
            <section className="portal-support-detail-section" aria-label={zh ? "附件" : "Attachments"}>
              <h4>{zh ? "附件" : "Attachments"}</h4>
              <p className="portal-support-hint">
                {zh ? "暂无附件（附件上传即将支持）。" : "No attachments yet (uploads coming soon)."}
              </p>
            </section>
            <section className="portal-support-detail-section" aria-label={zh ? "回复记录" : "Replies"}>
              <h4>{zh ? "回复记录" : "Replies"}</h4>
              {timeline.length === 0 ? (
                <p className="portal-support-hint">
                  {zh ? "暂无回复，客服回复后会显示在这里。" : "No replies yet; agent replies will appear here."}
                </p>
              ) : (
                <ol className="portal-ticket-messages">
                  {timeline.map((item) => (
                    <li
                      key={item.id}
                      className={item.authorRole === "user"
                        ? "portal-ticket-message portal-ticket-message--user"
                        : "portal-ticket-message portal-ticket-message--agent"}
                    >
                      <span className="portal-ticket-message__who">
                        {item.authorRole === "user" ? (zh ? "我" : "Me") : (zh ? "客服" : "Support")}
                        <small>{formatTime(item.createdAt, zh)}</small>
                      </span>
                      <p>{item.body}</p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            {request.status === "CLOSED" ? (
              <p className="portal-ticket-notice" role="status">
                {zh
                  ? "工单已关闭。关闭后 30 天内回复可重开一次；超过期限请新建工单。"
                  : "This ticket is closed. A reply within 30 days can reopen it once; after that, please open a new ticket."}
              </p>
            ) : null}
            <form className="portal-ticket-form" onSubmit={submitReply}>
              <label className="portal-ticket-field" htmlFor="portal-ticket-reply">
                <span>{request.status === "WAITING_USER"
                  ? (zh ? "补充信息" : "Add information")
                  : (zh ? "回复客服" : "Reply")}</span>
                <textarea
                  id="portal-ticket-reply"
                  value={reply}
                  onChange={(event) => setReply(event.target.value)}
                  maxLength={2000}
                  placeholder={zh ? "补充信息或回复客服（6–1200 字）" : "Add details or reply (6–1200 characters)"}
                />
              </label>
              <div className="portal-ticket-form__foot">
                <small>{replyLength} / 1200</small>
                <button
                  type="submit"
                  className="portal-ticket-btn portal-ticket-btn--primary"
                  disabled={replying || !isValidSupportMessage(reply)}
                >
                  <Send aria-hidden="true" />
                  {replying ? (zh ? "发送中…" : "Sending…") : (zh ? "发送回复" : "Send reply")}
                </button>
              </div>
              {replyFailure ? (
                <p className="portal-ticket-notice portal-ticket-notice--error" role="alert">
                  {failureCopy(replyFailure, zh)}
                </p>
              ) : null}
            </form>
          </>
        );
      })() : null}
    </div>
  ) : null;

  return (
    <section className={`portal-support-center${popup ? " portal-support-center--popup" : ""}`} aria-label={zh ? "支持中心" : "Support center"}>
      <div className="portal-support-head">
        <h2><LifeBuoy aria-hidden="true" />{zh ? "支持中心" : "Support center"}</h2>
        <p>
          {zh
            ? "我们随时为您提供帮助，快速解答使用问题、处理账户与订阅相关需求。请勿在工单中发送密码或订阅原始链接。"
            : "We are here to help with usage questions and account or subscription needs. Never send passwords or raw subscription links."}
        </p>
      </div>

      <div className="portal-support-tabs" role="tablist" aria-label={zh ? "支持中心" : "Support center"}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`portal-support-tab-${item.id}`}
            aria-selected={tab === item.id && !detailOpen}
            aria-controls={`portal-support-panel-${item.id}`}
            data-selected={(tab === item.id && !detailOpen) || undefined}
            onClick={() => {
              detailIdRef.current = null;
              setDetail(null);
              setDetailFailure(null);
              setTab(item.id);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {createNotice ? (
        <p className="portal-ticket-notice portal-ticket-notice--success" role="status">{createNotice}</p>
      ) : null}
      {unavailable ? (
        <p className="portal-ticket-notice" role="status">
          {zh
            ? "支持中心工单暂未启用，请稍后再试；常见问题与指导中心仍可正常查看。"
            : "Support tickets are not enabled yet. The FAQ and guide center remain available."}
        </p>
      ) : null}

      {/* Tab panels stay mounted (hidden) so switching tabs never
          remounts the form, loses a draft, or refetches the list. */}
      {detailView}
      <div hidden={detailOpen || tab !== "submit"}>
        <div
          role="tabpanel"
          id="portal-support-panel-submit"
          aria-labelledby="portal-support-tab-submit"
          className="portal-support-submit"
        >
          {popup ? submitForm : (
            <div className="portal-support-columns">
              {submitForm}
              {sideCards}
            </div>
          )}
        </div>
      </div>
      <div hidden={detailOpen || tab !== "tickets"}>
        <div
          role="tabpanel"
          id="portal-support-panel-tickets"
          aria-labelledby="portal-support-tab-tickets"
        >
          {popup ? ticketTable("portal-support-tickets") : null}
        </div>
      </div>
      <div hidden={detailOpen || tab !== "faq"}>
        <div
          role="tabpanel"
          id="portal-support-panel-faq"
          aria-labelledby="portal-support-tab-faq"
          
        >
          <section className="portal-support-form-card" aria-label={zh ? "常见问题" : "FAQ"}>
            <h3 className="portal-support-card-title">
              <CircleHelp aria-hidden="true" />{zh ? "常见问题" : "FAQ"}
            </h3>
            {faqList(false)}
          </section>
        </div>
      </div>
      {/* Page variant: one shared ticket table under submit/tickets
          (single instance, so no duplicate rows in the DOM). */}
      {!popup && !detailOpen && tab !== "faq"
        ? ticketTable("portal-support-page")
        : null}
    </section>
  );
}
