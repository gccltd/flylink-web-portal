import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, LifeBuoy, RefreshCw, Send } from "lucide-react";
import { createSecurePortalSetupIdempotencyKey } from "../secure-idempotency-key";
import type { PortalSupportCategory } from "../user-portal-types";
import {
  foldSupportMessage,
  isValidSupportMessage,
  PortalSupportClientError,
  type PortalSupportClient,
  type PortalSupportDetail,
  type PortalSupportErrorCode,
  type PortalSupportStatus,
  type PortalSupportTicket,
} from "./support-client";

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
};

type Failure = { code: PortalSupportErrorCode; retryAfterSeconds: number | null };

const LIST_LIMIT = 20;
const DETAIL_LIMIT = 100;
const DEFAULT_POLL_MS = 15_000;

function categoryLabel(category: PortalSupportCategory, zh: boolean): string {
  return {
    subscription: zh ? "订阅申请" : "Subscription",
    client_import: zh ? "客户端导入" : "Client import",
    account_security: zh ? "账号安全" : "Account security",
    other: zh ? "其他问题" : "Other",
  }[category];
}

function supportStatusLabel(status: PortalSupportStatus, zh: boolean): string {
  return {
    OPEN: zh ? "待处理" : "Open",
    IN_PROGRESS: zh ? "处理中" : "In progress",
    WAITING_USER: zh ? "待你回复" : "Waiting for you",
    RESOLVED: zh ? "已解决" : "Resolved",
    CLOSED: zh ? "已关闭" : "Closed",
  }[status];
}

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
    invalid_input: zh
      ? "内容不符合要求：问题描述需为 6–1200 字，请检查后重试。"
      : "Check the content: the description must be 6–1200 characters.",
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
      ? "客服工单暂未启用或暂时不可用，请稍后再试；急需帮助可邮件联系 support@gccwebos.com。"
      : "Support tickets are not enabled yet or are temporarily unavailable. Try again later, or email support@gccwebos.com.",
    invalid_session: zh
      ? "登录状态已失效，请重新登录后再试。"
      : "Your session has expired. Sign in again and retry.",
    request_failed: zh
      ? "请求失败，请稍后重试。"
      : "The request failed. Try again later.",
    request_aborted: "",
  }[failure.code];
}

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
}: Props) {
  const zh = locale === "zh";
  const unavailable = !supportClient || !sessionRef;

  const [category, setCategory] = useState<PortalSupportCategory>("client_import");
  const [message, setMessage] = useState("");
  const [creating, setCreating] = useState(false);
  const [createFailure, setCreateFailure] = useState<Failure | null>(null);
  const [createNotice, setCreateNotice] = useState("");

  const [tickets, setTickets] = useState<PortalSupportTicket[]>([]);
  const [listCursor, setListCursor] = useState<string | null>(null);
  const [listHasNext, setListHasNext] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [listFailure, setListFailure] = useState<Failure | null>(null);
  const [listLoaded, setListLoaded] = useState(false);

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

  const loadList = useCallback(async (cursor: string | null) => {
    if (!supportClient || !sessionRef) return;
    setListLoading(true);
    try {
      const page = await supportClient.list({ sessionRef, limit: LIST_LIMIT, cursor });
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
  }, [supportClient, sessionRef, noteFailure]);

  useEffect(() => {
    if (!unavailable) void loadList(null);
  }, [unavailable, loadList]);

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

  function openTicket(ticketId: string) {
    detailIdRef.current = ticketId;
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
    void loadList(null);
  }

  async function submitCreate(event: FormEvent) {
    event.preventDefault();
    if (!supportClient || !sessionRef || creating || !isValidSupportMessage(message)) return;
    const folded = foldSupportMessage(message);
    const fingerprint = `${category}\n${folded}`;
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
        idempotencyKey: createKey.current.key,
      });
      if (!mounted.current) return;
      createKey.current = null;
      setMessage("");
      setCreateNotice(zh
        ? `工单已提交，编号 ${result.request.id}。客服回复会显示在工单详情里。`
        : `Ticket submitted: ${result.request.id}. Replies will appear in the ticket detail.`);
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

  const messageLength = [...foldSupportMessage(message)].length;
  const replyLength = [...foldSupportMessage(reply)].length;

  return (
    <section className="portal-ticket-center" aria-label={zh ? "联系客服" : "Contact support"}>
      <div className="portal-ticket-card">
        <div className="portal-ticket-card__head">
          <h2>
            <LifeBuoy aria-hidden="true" />
            {zh ? "联系客服" : "Contact support"}
          </h2>
          <p>
            {zh
              ? "提交工单后，客服回复会显示在本页工单详情里。请勿在工单中发送密码或订阅原始链接。"
              : "After submitting, agent replies appear in the ticket detail here. Never send passwords or raw subscription links."}
          </p>
        </div>

        {createNotice ? (
          <p className="portal-ticket-notice portal-ticket-notice--success" role="status">{createNotice}</p>
        ) : null}
        {unavailable ? (
          <p className="portal-ticket-notice" role="status">
            {zh
              ? "客服工单暂未启用，急需帮助可邮件联系 support@gccwebos.com。"
              : "Support tickets are not enabled yet. Email support@gccwebos.com if urgent."}
          </p>
        ) : detail || detailLoading || detailFailure ? (
          <div className="portal-ticket-detail">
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
            {detail ? (
              <>
                <div className="portal-ticket-detail__meta">
                  <strong>{categoryLabel(detail.request.category, zh)}</strong>
                  <span className="portal-ticket-status" data-status={detail.request.status}>
                    {supportStatusLabel(detail.request.status, zh)}
                  </span>
                  <small>{detail.request.id}</small>
                  <small>
                    {zh ? "更新于 " : "Updated "}{formatTime(detail.request.updatedAt, zh)}
                  </small>
                </div>
                <ol className="portal-ticket-messages">
                  {detail.messages.map((item) => (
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
                {detail.request.status === "CLOSED" ? (
                  <p className="portal-ticket-notice" role="status">
                    {zh
                      ? "工单已关闭。关闭后 30 天内回复可重开一次；超过期限请新建工单。"
                      : "This ticket is closed. A reply within 30 days can reopen it once; after that, please open a new ticket."}
                  </p>
                ) : null}
                <form className="portal-ticket-form" onSubmit={submitReply}>
                  <label className="portal-ticket-field" htmlFor="portal-ticket-reply">
                    <span>{zh ? "回复客服" : "Reply"}</span>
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
            ) : null}
          </div>
        ) : (
          <>
            <form className="portal-ticket-form" onSubmit={submitCreate}>
              <label className="portal-ticket-field" htmlFor="portal-ticket-category">
                <span>{zh ? "问题类型" : "Request type"}</span>
                <select
                  id="portal-ticket-category"
                  value={category}
                  onChange={(event) => setCategory(event.target.value as PortalSupportCategory)}
                >
                  {(["subscription", "client_import", "account_security", "other"] as const).map((item) => (
                    <option key={item} value={item}>{categoryLabel(item, zh)}</option>
                  ))}
                </select>
              </label>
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
                />
              </label>
              <div className="portal-ticket-form__foot">
                <small>{messageLength} / 1200</small>
                <button
                  type="submit"
                  className="portal-ticket-btn portal-ticket-btn--primary"
                  disabled={creating || !isValidSupportMessage(message)}
                >
                  <Send aria-hidden="true" />
                  {creating ? (zh ? "提交中…" : "Submitting…") : (zh ? "提交工单" : "Submit ticket")}
                </button>
              </div>
              {createFailure ? (
                <p className="portal-ticket-notice portal-ticket-notice--error" role="alert">
                  {failureCopy(createFailure, zh)}
                </p>
              ) : null}
            </form>

            <div className="portal-ticket-list">
              <div className="portal-ticket-list__head">
                <h3>{zh ? "我的工单" : "My tickets"}</h3>
                <button
                  type="button"
                  className="portal-ticket-btn portal-ticket-btn--secondary"
                  disabled={listLoading}
                  onClick={() => void loadList(null)}
                >
                  <RefreshCw aria-hidden="true" />
                  {zh ? "刷新" : "Refresh"}
                </button>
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
                  {zh ? "暂无工单。遇到问题时在上方提交，客服会在这里回复。" : "No tickets yet. Submit one above and replies will appear here."}
                </p>
              ) : null}
              <ul className="portal-ticket-tickets">
                {tickets.map((ticket) => (
                  <li key={ticket.id}>
                    <button type="button" className="portal-ticket-ticket" onClick={() => openTicket(ticket.id)}>
                      <span className="portal-ticket-ticket__main">
                        <strong>{categoryLabel(ticket.category, zh)}</strong>
                        <small>{ticket.id}</small>
                      </span>
                      <span className="portal-ticket-status" data-status={ticket.status}>
                        {supportStatusLabel(ticket.status, zh)}
                      </span>
                      <small>{formatTime(ticket.updatedAt, zh)}</small>
                    </button>
                  </li>
                ))}
              </ul>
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
            </div>
          </>
        )}
      </div>
    </section>
  );
}
