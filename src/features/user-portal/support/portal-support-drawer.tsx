import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ChevronDown,
  CircleHelp,
  MessagesSquare,
  Paperclip,
  ReceiptText,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import { createSecurePortalSetupIdempotencyKey } from "../secure-idempotency-key";
import type { PortalSupportCategory } from "../user-portal-types";
import { portalAssetPath } from "../portal-entry";
import {
  foldSupportMessage,
  isValidSupportContactEmail,
  isValidSupportMessage,
  isValidSupportTitle,
  PortalSupportClientError,
  SUPPORT_CATEGORIES,
  SUPPORT_PLATFORMS,
  SUPPORT_URGENCIES,
  type PortalSupportClient,
  type PortalSupportDetail,
  type PortalSupportErrorCode,
  type PortalSupportPlatform,
  type PortalSupportTicket,
  type PortalSupportUrgency,
} from "./support-client";
import { SUPPORT_FAQ_ENTRIES, type PortalSupportNavigateView } from "./support-faq";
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
import type { PortalSupportPrefill } from "./portal-support-panel";
import { SupportAssistantChat } from "./assistant/runtime";
import type { AssistantTicketPreview } from "./assistant/types";

// AI support drawer (2026-12-12 guided collection; 2026-12-14 true
// AI assistant): right-side 440px drawer (push >=1280px, overlay
// below, full-width mobile). Default chat is the assistant-ui AI
// assistant streaming from the FlyLink BFF (model calls server-side
// in the Worker, default-off switch, no fake answers when disabled).
// The progressive guided ticket collection remains as the fallback
// entry; related orders, my tickets and FAQ are secondary panels.
// Assistant ticket previews are only created after user confirmation
// through the existing support create endpoint.

type Props = {
  locale: "zh" | "en";
  open: boolean;
  onClose: () => void;
  supportClient?: PortalSupportClient | null;
  sessionRef?: string | null;
  sessionGeneration?: number;
  onSessionInvalid?: () => void;
  contactEmail?: string | null;
  orderClients?: SupportOrderClients;
  prefill?: PortalSupportPrefill | null;
  onNavigate?: (view: PortalSupportNavigateView) => void;
};

type Step =
  | "category" | "platform" | "title" | "description"
  | "urgency" | "order" | "email" | "summary" | "done";
type DrawerView = "chat" | "tickets" | "faq" | "orders";
type ChatMessage = { id: number; role: "assistant" | "user"; text: string };
type Failure = { code: PortalSupportErrorCode; retryAfterSeconds: number | null };

const STEP_ORDER: Step[] = [
  "category", "platform", "title", "description", "urgency", "order", "email", "summary",
];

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
    not_found: zh ? "工单不存在或已不可见，请返回列表刷新。" : "This ticket is not visible. Go back and refresh.",
    state_conflict: zh
      ? "当前状态下不能继续回复（如已关闭且超过可重开期限）。如仍需帮助，请新建工单。"
      : "Replies are not accepted in the current state. Please open a new ticket if you still need help.",
    rate_limited: zh
      ? `提交过于频繁，请${failure.retryAfterSeconds ? `约 ${failure.retryAfterSeconds} 秒后` : "稍后"}再试。`
      : "Too many submissions. Try again later.",
    not_enabled: zh
      ? "支持中心工单暂未启用或暂时不可用，请稍后再试。"
      : "Support tickets are not enabled yet or are temporarily unavailable.",
    invalid_session: zh ? "登录状态已失效，请重新登录后再试。" : "Your session has expired. Sign in again and retry.",
    request_failed: zh ? "请求失败，请稍后重试。" : "The request failed. Try again later.",
    request_aborted: "",
  }[failure.code];
}

function formatTime(iso: string, zh: boolean): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).format(date);
}

export function PortalSupportDrawer(props: Props) {
  return (
    <PortalSupportDrawerContent
      key={`${props.sessionGeneration ?? 0}:${props.sessionRef ?? "none"}`}
      {...props}
    />
  );
}

function PortalSupportDrawerContent({
  locale,
  open,
  onClose,
  supportClient = null,
  sessionRef = null,
  onSessionInvalid,
  contactEmail: prefillEmail = null,
  orderClients,
  prefill = null,
  onNavigate,
}: Props) {
  const zh = locale === "zh";
  const unavailable = !supportClient || !sessionRef;

  const [view, setView] = useState<DrawerView>("chat");
  const [chatMode, setChatMode] = useState<"assistant" | "ticket">("assistant");
  const [assistantPreview, setAssistantPreview] =
    useState<AssistantTicketPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const assistantAvailable = Boolean(supportClient?.respondAssistant) && !unavailable;
  const [step, setStep] = useState<Step>("category");
  const [editing, setEditing] = useState(false);
  const [category, setCategory] = useState<PortalSupportCategory | null>(null);
  const [platform, setPlatform] = useState<PortalSupportPlatform | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [urgency, setUrgency] = useState<PortalSupportUrgency | null>(null);
  const [relatedOrder, setRelatedOrder] = useState<SupportRelatedOrderSelection | null>(null);
  const [contactEmail, setContactEmail] = useState(prefillEmail ?? "");
  const [input, setInput] = useState("");
  const [creating, setCreating] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [{
    id: 0,
    role: "assistant",
    text: zh
      ? "你好，我是FlinkVPN智能客服。先选一下问题类型，我会一步步帮你整理成工单，客服回复会显示在「我的工单」里。请勿发送密码或订阅原始链接。"
      : "Hi, I'm the FlinkVPN support assistant. Pick a request type first and I'll collect the details step by step into a ticket. Never send passwords or raw subscription links.",
  }]);
  const messageSeq = useRef(1);
  const createKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const replyKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const invalidSession = useRef(onSessionInvalid);
  useEffect(() => { invalidSession.current = onSessionInvalid; }, [onSessionInvalid]);
  const noteFailure = useCallback((failure: Failure) => {
    if (failure.code === "invalid_session") invalidSession.current?.();
  }, []);

  const say = useCallback((role: ChatMessage["role"], text: string) => {
    const id = messageSeq.current;
    messageSeq.current += 1;
    setMessages((current) => [...current, { id, role, text }]);
  }, []);

  const promptFor = useCallback((next: Step): string => ({
    category: zh ? "请选择问题类型：" : "Choose a request type:",
    platform: zh ? "你用的客户端平台是？（可跳过）" : "Which client platform? (optional)",
    title: zh ? "用一句话概括问题（6–100 字），在下方输入：" : "Summarize the issue in one line (6–100 characters):",
    description: zh
      ? "再描述一下细节：遇到的现象、客户端名称和已经试过的步骤（6–1200 字）。"
      : "Now the details: what happens, the client name, and steps you tried (6–1200 characters).",
    urgency: zh ? "紧急程度是？" : "How urgent is it?",
    order: zh ? "要关联一个订单吗？关联后客服能更快定位（可选）。" : "Link a related order? It helps support locate the issue (optional).",
    email: zh ? "最后确认联系邮箱，客服可能通过邮箱与你确认。" : "Finally, confirm a contact email.",
    summary: zh ? "都整理好了，请确认下面的内容，点任意一项可以回改；没问题就提交工单。" : "All set — review below, tap any item to edit, then submit.",
    done: "",
  })[next], [zh]);

  // Advance to the next unanswered step (skipping already-filled
  // optional/description steps), or back to the summary when editing.
  const advance = useCallback((from: Step, filled: {
    description?: string; relatedOrder?: SupportRelatedOrderSelection | null;
  } = {}) => {
    if (editing) {
      setEditing(false);
      setStep("summary");
      say("assistant", promptFor("summary"));
      return;
    }
    let index = STEP_ORDER.indexOf(from) + 1;
    while (index < STEP_ORDER.length) {
      const candidate = STEP_ORDER[index];
      if (candidate === "description" && isValidSupportMessage(filled.description ?? description)) {
        index += 1;
        continue;
      }
      if (candidate === "order" && (filled.relatedOrder ?? relatedOrder)) {
        index += 1;
        continue;
      }
      break;
    }
    const next = STEP_ORDER[Math.min(index, STEP_ORDER.length - 1)];
    setStep(next);
    say("assistant", promptFor(next));
  }, [editing, description, relatedOrder, promptFor, say]);

  // ---- tickets secondary panel ----
  const [tickets, setTickets] = useState<PortalSupportTicket[]>([]);
  const [ticketsLoaded, setTicketsLoaded] = useState(false);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [ticketsFailure, setTicketsFailure] = useState<Failure | null>(null);
  const [ticketQuery, setTicketQuery] = useState("");
  const [detail, setDetail] = useState<PortalSupportDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailFailure, setDetailFailure] = useState<Failure | null>(null);
  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);
  const detailIdRef = useRef<string | null>(null);
  const listFlight = useRef<Promise<void> | null>(null);

  const loadTickets = useCallback((q = "") => {
    if (!supportClient || !sessionRef) return Promise.resolve();
    if (!q && listFlight.current) return listFlight.current;
    const flight = (async () => {
      setTicketsLoading(true);
      try {
        const page = await supportClient.list({
          sessionRef, limit: 20, ...(q.trim() ? { q: q.trim() } : {}),
        });
        if (!mounted.current) return;
        setTickets(page.items);
        setTicketsLoaded(true);
        setTicketsFailure(null);
      } catch (error) {
        if (!mounted.current) return;
        const failure = failureOf(error);
        if (failure.code !== "request_aborted") {
          setTicketsFailure(failure);
          noteFailure(failure);
        }
      } finally {
        if (mounted.current) setTicketsLoading(false);
      }
    })();
    if (!q) {
      listFlight.current = flight;
      void flight.finally(() => {
        if (listFlight.current === flight) listFlight.current = null;
      });
    }
    return flight;
  }, [supportClient, sessionRef, noteFailure]);

  const loadDetail = useCallback(async (ticketId: string, silent: boolean) => {
    if (!supportClient || !sessionRef) return;
    if (!silent) setDetailLoading(true);
    try {
      const next = await supportClient.detail({ sessionRef, ticketId, limit: 100 });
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

  const openTicket = useCallback((ticketId: string) => {
    detailIdRef.current = ticketId;
    setView("tickets");
    setDetail(null);
    setDetailFailure(null);
    setReply("");
    void loadDetail(ticketId, false);
  }, [loadDetail]);

  // Silent detail refresh while the drawer is open on a ticket.
  const detailId = detail?.request.id ?? null;
  useEffect(() => {
    if (!open || !detailId || unavailable) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadDetail(detailId, true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [open, detailId, unavailable, loadDetail]);

  const openTickets = useCallback(() => {
    detailIdRef.current = null;
    setDetail(null);
    setView("tickets");
    if (!ticketsLoaded) void loadTickets();
  }, [ticketsLoaded, loadTickets]);

  // Summon prefill: applied once per seq; reopening without new intent
  // restores the conversation untouched.
  const prefillApplied = useRef(0);
  useEffect(() => {
    if (!prefill || prefillApplied.current === prefill.seq) return;
    prefillApplied.current = prefill.seq;
    if (prefill.category) {
      setChatMode("ticket");
      setCategory(prefill.category);
      // Source-context prefill only steers a fresh (or finished)
      // conversation; a mid-flow draft is never reset by an entry click.
      if (step === "category" || step === "done") {
        if (step === "done") restartFlow();
        say("user", supportCategoryLabel(prefill.category, zh));
        setStep("platform");
        say("assistant", promptFor("platform"));
      }
    }
    if (prefill.relatedOrder) {
      setRelatedOrder(prefill.relatedOrder);
      say("assistant", zh
        ? `已为你关联订单 ${prefill.relatedOrder.id}（${prefill.relatedOrder.label}）。`
        : `Linked order ${prefill.relatedOrder.id} (${prefill.relatedOrder.label}) for you.`);
    }
    if (prefill.ticketId) {
      openTicket(prefill.ticketId);
    } else if (prefill.tab === "tickets") {
      openTickets();
    } else if (prefill.tab === "faq") {
      setView("faq");
    } else if (prefill.tab === "submit") {
      setChatMode("ticket");
      setView("chat");
    }
    // say/promptFor/openTicket/openTickets are stable enough; seq guards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  // Focus management: opening focuses the capsule input; closing
  // returns focus to the opener (robot button / topbar entry).
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      restoreFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
      wasOpen.current = true;
      return () => window.clearTimeout(timer);
    }
    if (!open && wasOpen.current) {
      wasOpen.current = false;
      restoreFocusRef.current?.focus?.();
    }
    return undefined;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (el && view === "chat") el.scrollTop = el.scrollHeight;
  }, [messages, step, view, open]);

  // ---- chat answers ----
  function answerCategory(value: PortalSupportCategory) {
    setCategory(value);
    say("user", supportCategoryLabel(value, zh));
    advance("category");
  }
  function answerPlatform(value: PortalSupportPlatform | null) {
    setPlatform(value);
    say("user", value ? supportPlatformLabel(value, zh) : (zh ? "跳过平台" : "Skip platform"));
    advance("platform");
  }
  function answerUrgency(value: PortalSupportUrgency) {
    setUrgency(value);
    say("user", supportUrgencyLabel(value, zh));
    advance("urgency");
  }
  function answerOrderSkip() {
    say("user", zh ? "不关联订单" : "No linked order");
    advance("order");
  }
  function answerEmail(value: string) {
    setContactEmail(value);
    say("user", value || (zh ? "不留邮箱" : "No email"));
    advance("email");
  }

  function sendInput(event?: FormEvent) {
    event?.preventDefault();
    const text = foldSupportMessage(input);
    if (!text) return;
    setInput("");
    if (step === "title") {
      if (!isValidSupportTitle(text)) {
        say("user", text);
        say("assistant", zh ? "标题需为 6–100 字，再补充一下：" : "The title needs 6–100 characters:");
        return;
      }
      setTitle(text);
      say("user", text);
      advance("title");
      return;
    }
    if (step === "description") {
      if (!isValidSupportMessage(text)) {
        say("user", text);
        say("assistant", zh ? "描述需为 6–1200 字，再补充一下细节：" : "The description needs 6–1200 characters:");
        return;
      }
      setDescription(text);
      say("user", text);
      advance("description", { description: text });
      return;
    }
    if (step === "email") {
      if (!isValidSupportContactEmail(text)) {
        say("user", text);
        say("assistant", zh ? "这个邮箱格式看起来不对，检查一下，或点「不留邮箱」：" : "That email looks invalid — check it, or choose no email:");
        return;
      }
      answerEmail(text);
      return;
    }
    // Free text during chip steps: keep it as the description draft so
    // nothing the user typed is lost, and keep the current question.
    say("user", text);
    if (isValidSupportMessage(text) && !isValidSupportMessage(description)) {
      setDescription(text);
      say("assistant", zh
        ? "收到，我先把这段记为问题描述。继续上面的选择即可，描述之后还能回改。"
        : "Got it — saved as the description draft. Continue with the choices above; you can edit it later.");
    } else {
      say("assistant", zh
        ? "收到。先完成上面的选择，细节可以写进问题描述里。"
        : "Got it. Finish the choice above first; details can go into the description.");
    }
  }

  const emailValid = contactEmail.trim() === "" || isValidSupportContactEmail(contactEmail.trim());
  const canSubmit = !creating && !unavailable && Boolean(category)
    && isValidSupportTitle(title) && isValidSupportMessage(description) && emailValid;

  async function submitTicket() {
    if (!supportClient || !sessionRef || !category || !canSubmit) return;
    const foldedTitle = foldSupportMessage(title);
    const folded = foldSupportMessage(description);
    const email = contactEmail.trim();
    const fingerprint = [category, platform ?? "", foldedTitle, folded, urgency ?? "general", email,
      relatedOrder ? `${relatedOrder.kind}:${relatedOrder.id}` : ""].join("\n");
    if (createKey.current?.fingerprint !== fingerprint) {
      createKey.current = {
        fingerprint,
        key: `support-${createSecurePortalSetupIdempotencyKey()}`,
      };
    }
    setCreating(true);
    try {
      const result = await supportClient.create({
        sessionRef,
        category,
        message: folded,
        clientTarget: "clash",
        title: foldedTitle,
        ...(platform ? { platform } : {}),
        urgency: urgency ?? "general",
        ...(email ? { contactEmail: email } : {}),
        ...(relatedOrder
          ? { relatedOrderId: relatedOrder.id, relatedOrderKind: relatedOrder.kind }
          : {}),
        idempotencyKey: createKey.current.key,
      });
      if (!mounted.current) return;
      createKey.current = null;
      setSubmittedId(result.request.id);
      setStep("done");
      say("assistant", zh
        ? `工单已提交，编号 ${result.request.id}。客服回复会显示在工单详情里，进度也可在通知中心查看。`
        : `Ticket submitted: ${result.request.id}. Replies appear in the ticket detail and the notification center.`);
      setTicketsLoaded(false);
      void loadTickets();
    } catch (error) {
      if (!mounted.current) return;
      const failure = failureOf(error);
      if (failure.code !== "request_aborted") {
        say("assistant", failureCopy(failure, zh));
        noteFailure(failure);
      }
    } finally {
      if (mounted.current) setCreating(false);
    }
  }

  function restartFlow() {
    setCategory(null);
    setPlatform(null);
    setTitle("");
    setDescription("");
    setUrgency(null);
    setRelatedOrder(null);
    setSubmittedId(null);
    setEditing(false);
    setStep("category");
    say("assistant", zh ? "好的，我们重新开始。请选择问题类型：" : "Sure, let's start over. Choose a request type:");
  }

  function editField(field: Step) {
    setEditing(true);
    setStep(field);
    say("assistant", promptFor(field));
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
    try {
      const result = await supportClient.reply({
        sessionRef, ticketId, message: folded,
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
        setDetailFailure(failure);
        noteFailure(failure);
      }
    } finally {
      if (mounted.current) setReplying(false);
    }
  }

  async function confirmAssistantPreview() {
    if (!supportClient || !sessionRef || !assistantPreview || previewBusy) return;
    const preview = assistantPreview;
    const fingerprint = JSON.stringify(preview);
    if (previewKey.current?.fingerprint !== fingerprint) {
      previewKey.current = {
        fingerprint,
        key: `support-${createSecurePortalSetupIdempotencyKey()}`,
      };
    }
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const result = await supportClient.create({
        sessionRef,
        category: preview.category,
        message: preview.message,
        clientTarget: "clash",
        title: preview.title,
        ...(preview.platform ? { platform: preview.platform } : {}),
        urgency: preview.urgency,
        ...(prefillEmail ? { contactEmail: prefillEmail } : {}),
        ...(preview.relatedOrderId
          ? {
            relatedOrderId: preview.relatedOrderId,
            ...(preview.relatedOrderKind
              ? { relatedOrderKind: preview.relatedOrderKind }
              : {}),
          }
          : {}),
        idempotencyKey: previewKey.current.key,
      });
      if (!mounted.current) return;
      previewKey.current = null;
      setAssistantPreview(null);
      setTicketsLoaded(false);
      openTicket(result.request.id);
    } catch (error) {
      if (!mounted.current) return;
      const failure = failureOf(error);
      if (failure.code !== "request_aborted") {
        setPreviewError(failureCopy(failure, zh));
        noteFailure(failure);
      }
    } finally {
      if (mounted.current) setPreviewBusy(false);
    }
  }

  const summaryRows: Array<{ field: Step; label: string; value: string }> = [
    { field: "category", label: zh ? "问题类型" : "Type", value: category ? supportCategoryLabel(category, zh) : "—" },
    { field: "platform", label: zh ? "客户端平台" : "Platform", value: platform ? supportPlatformLabel(platform, zh) : (zh ? "未填写" : "Not set") },
    { field: "title", label: zh ? "问题标题" : "Title", value: title || "—" },
    { field: "description", label: zh ? "问题描述" : "Description", value: description || "—" },
    { field: "urgency", label: zh ? "紧急程度" : "Urgency", value: urgency ? supportUrgencyLabel(urgency, zh) : supportUrgencyLabel("general", zh) },
    {
      field: "order",
      label: zh ? "关联订单" : "Related order",
      value: relatedOrder ? `${relatedOrder.label} · ${relatedOrder.id}` : (zh ? "不关联" : "None"),
    },
    { field: "email", label: zh ? "联系邮箱" : "Contact email", value: contactEmail.trim() || (zh ? "不留邮箱" : "None") },
  ];

  const inputPlaceholder = step === "title"
    ? (zh ? "输入问题标题（6–100 字）" : "Type the title (6–100 characters)")
    : step === "description"
      ? (zh ? "描述问题细节（6–1200 字）" : "Describe the issue (6–1200 characters)")
      : step === "email"
        ? (zh ? "输入联系邮箱" : "Type a contact email")
        : (zh ? "输入消息，或直接描述你的问题…" : "Type a message, or describe your issue…");

  return (
    <aside
      className="portal-support-drawer"
      data-support-drawer="true"
      data-open={open || undefined}
      role="dialog"
      aria-modal="false"
      aria-label={zh ? "AI 智能客服" : "AI support assistant"}
      aria-hidden={!open || undefined}
      inert={!open ? true : undefined}
    >
      <div className="portal-support-drawer__inner">
        <header className="portal-support-drawer__head">
          {view !== "chat" ? (
            <button
              type="button"
              className="portal-support-drawer__icon-btn"
              aria-label={zh ? "返回对话" : "Back to chat"}
              onClick={() => {
                detailIdRef.current = null;
                setDetail(null);
                setView("chat");
              }}
            >
              <ArrowLeft aria-hidden="true" />
            </button>
          ) : (
            <img
              className="portal-support-drawer__robot"
              src={portalAssetPath("portal-brand-robot.webp")}
              alt=""
              width="32"
              height="32"
              decoding="async"
            />
          )}
          <h2>
            {view === "tickets"
              ? (zh ? "我的工单" : "My tickets")
              : view === "faq"
                ? (zh ? "常见问题" : "FAQ")
                : view === "orders"
                  ? (zh ? "选择关联订单" : "Choose a related order")
                  : (zh ? "AI 智能客服" : "AI support")}
          </h2>
          <div className="portal-support-drawer__head-actions">
            <button
              type="button"
              className="portal-support-drawer__head-btn"
              aria-pressed={view === "tickets"}
              onClick={openTickets}
            >
              <MessagesSquare aria-hidden="true" />
              {zh ? "我的工单" : "Tickets"}
            </button>
            <button
              type="button"
              className="portal-support-drawer__head-btn"
              aria-pressed={view === "faq"}
              onClick={() => setView("faq")}
            >
              <CircleHelp aria-hidden="true" />
              {zh ? "常见问题" : "FAQ"}
            </button>
            <button
              type="button"
              className="portal-support-drawer__icon-btn"
              aria-label={zh ? "关闭智能客服" : "Close support assistant"}
              onClick={onClose}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        </header>

        {assistantAvailable ? (
          // Kept mounted (hidden) across view/mode switches so the
          // in-memory assistant conversation survives page changes
          // inside the drawer.
          <div
            className="portal-assistant-mount"
            hidden={!(view === "chat" && chatMode === "assistant")}
            aria-hidden={!(view === "chat" && chatMode === "assistant") || undefined}
          >
          <SupportAssistantChat
            locale={locale}
            respond={async ({ messages, signal }) => {
              const respondAssistant = supportClient!.respondAssistant!;
              return respondAssistant({ sessionRef: sessionRef!, messages, signal });
            }}
            preview={assistantPreview}
            onTicketPreview={(preview) => {
              setAssistantPreview(preview);
              setPreviewError(null);
            }}
            previewBusy={previewBusy}
            previewError={previewError}
            onConfirmPreview={() => void confirmAssistantPreview()}
            onDismissPreview={() => setAssistantPreview(null)}
            onOpenTicketFlow={() => setChatMode("ticket")}
          />
          </div>
        ) : null}

        {view === "chat" && (chatMode === "ticket" || !assistantAvailable) ? (
          <>
            {assistantAvailable ? (
              <p className="portal-assistant-thread__fallback">
                <button
                  type="button"
                  className="portal-support-link-btn"
                  onClick={() => setChatMode("assistant")}
                >
                  {zh ? "返回 AI 智能客服对话" : "Back to AI assistant chat"}
                </button>
              </p>
            ) : null}
            <div className="portal-support-drawer__scroll" ref={scrollRef}>
              <ol className="portal-support-chat" aria-live="polite">
                {messages.map((message) => (
                  <li
                    key={message.id}
                    className={`portal-support-chat__msg portal-support-chat__msg--${message.role}`}
                  >
                    <p>{message.text}</p>
                  </li>
                ))}
              </ol>

              {unavailable ? (
                <p className="portal-ticket-notice" role="status">
                  {zh
                    ? "支持中心工单暂未启用，请稍后再试；常见问题与指导中心仍可正常查看。"
                    : "Support tickets are not enabled yet. The FAQ and guide center remain available."}
                </p>
              ) : null}

              {step === "category" ? (
                <div className="portal-support-chips" role="group" aria-label={zh ? "问题类型" : "Request type"}>
                  {SUPPORT_CATEGORIES.map((item) => (
                    <button key={item} type="button" className="portal-support-chip"
                      data-selected={category === item || undefined}
                      onClick={() => answerCategory(item)}>
                      {supportCategoryLabel(item, zh)}
                    </button>
                  ))}
                </div>
              ) : null}
              {step === "platform" ? (
                <div className="portal-support-chips" role="group" aria-label={zh ? "客户端平台" : "Client platform"}>
                  {SUPPORT_PLATFORMS.map((item) => (
                    <button key={item} type="button" className="portal-support-chip"
                      data-selected={platform === item || undefined}
                      onClick={() => answerPlatform(item)}>
                      {supportPlatformLabel(item, zh)}
                    </button>
                  ))}
                  <button type="button" className="portal-support-chip portal-support-chip--ghost"
                    onClick={() => answerPlatform(null)}>
                    {zh ? "跳过" : "Skip"}
                  </button>
                </div>
              ) : null}
              {step === "urgency" ? (
                <div className="portal-support-chips" role="group" aria-label={zh ? "紧急程度" : "Urgency"}>
                  {SUPPORT_URGENCIES.map((item) => (
                    <button key={item} type="button" className="portal-support-chip"
                      data-selected={urgency === item || undefined}
                      onClick={() => answerUrgency(item)}>
                      {supportUrgencyLabel(item, zh)}
                    </button>
                  ))}
                </div>
              ) : null}
              {step === "order" ? (
                <div className="portal-support-chips" role="group" aria-label={zh ? "关联订单" : "Related order"}>
                  {relatedOrder ? (
                    <span className="portal-support-related__chip">
                      <span>
                        <strong>{relatedOrder.label}</strong>
                        <small>{relatedOrder.id} · {supportRelatedOrderStatusLabel(relatedOrder.kind, relatedOrder.status, zh)} · {relatedOrder.amountLabel}</small>
                      </span>
                      <button type="button" className="portal-support-link-btn"
                        onClick={() => setRelatedOrder(null)}>
                        {zh ? "取消关联" : "Unlink"}
                      </button>
                    </span>
                  ) : null}
                  <button type="button" className="portal-support-chip"
                    onClick={() => setView("orders")}>
                    <ReceiptText aria-hidden="true" />
                    {zh ? "选择订单" : "Choose an order"}
                  </button>
                  {relatedOrder ? (
                    <button type="button" className="portal-support-chip"
                      onClick={() => advance("order")}>
                      {zh ? "就关联这个订单" : "Use this order"}
                    </button>
                  ) : (
                    <button type="button" className="portal-support-chip portal-support-chip--ghost"
                      onClick={answerOrderSkip}>
                      {zh ? "不关联订单" : "No linked order"}
                    </button>
                  )}
                </div>
              ) : null}
              {step === "email" ? (
                <div className="portal-support-chips" role="group" aria-label={zh ? "联系邮箱" : "Contact email"}>
                  {prefillEmail ? (
                    <button type="button" className="portal-support-chip"
                      onClick={() => answerEmail(prefillEmail)}>
                      {zh ? `使用 ${prefillEmail}` : `Use ${prefillEmail}`}
                    </button>
                  ) : null}
                  <button type="button" className="portal-support-chip portal-support-chip--ghost"
                    onClick={() => answerEmail("")}>
                    {zh ? "不留邮箱" : "No email"}
                  </button>
                </div>
              ) : null}

              {step === "summary" ? (
                <section className="portal-support-summary" aria-label={zh ? "工单内容确认" : "Ticket summary"}>
                  <dl>
                    {summaryRows.map((row) => (
                      <div key={row.field} className="portal-support-summary__row">
                        <dt>{row.label}</dt>
                        <dd>{row.value}</dd>
                        <button type="button" className="portal-support-link-btn"
                          aria-label={`${zh ? "修改" : "Edit"} ${row.label}`}
                          onClick={() => editField(row.field)}>
                          {zh ? "修改" : "Edit"}
                        </button>
                      </div>
                    ))}
                  </dl>
                  <button
                    type="button"
                    className="portal-ticket-btn portal-ticket-btn--primary portal-support-summary__submit"
                    disabled={!canSubmit}
                    onClick={() => void submitTicket()}
                  >
                    <Send aria-hidden="true" />
                    {creating ? (zh ? "提交中…" : "Submitting…") : (zh ? "提交工单" : "Submit ticket")}
                  </button>
                </section>
              ) : null}

              {step === "done" && submittedId ? (
                <div className="portal-support-chips" role="group" aria-label={zh ? "提交完成" : "Submitted"}>
                  <button type="button" className="portal-support-chip"
                    onClick={() => openTicket(submittedId)}>
                    {zh ? "查看我的工单" : "View my ticket"}
                  </button>
                  <button type="button" className="portal-support-chip portal-support-chip--ghost"
                    onClick={restartFlow}>
                    {zh ? "再提一个问题" : "Ask another question"}
                  </button>
                </div>
              ) : null}
            </div>

            <form className="portal-support-capsule" onSubmit={sendInput}>
              <div className="portal-support-capsule__row">
                <button
                  type="button"
                  className="portal-support-capsule__attach"
                  disabled
                  aria-disabled="true"
                  aria-label={zh ? "附件上传即将支持" : "Attachments coming soon"}
                  title={zh ? "附件上传即将支持" : "Attachments coming soon"}
                >
                  <Paperclip aria-hidden="true" />
                </button>
                <label className="sr-only" htmlFor="portal-support-capsule-input">
                  {zh ? "输入消息" : "Type a message"}
                </label>
                <textarea
                  id="portal-support-capsule-input"
                  ref={inputRef}
                  value={input}
                  rows={1}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      sendInput();
                    }
                  }}
                  placeholder={inputPlaceholder}
                />
                <button
                  type="submit"
                  className="portal-support-capsule__send"
                  disabled={!input.trim()}
                  aria-label={zh ? "发送" : "Send"}
                >
                  <Send aria-hidden="true" />
                </button>
              </div>
              <small className="portal-support-capsule__hint">
                {zh ? "附件上传即将支持" : "Attachments coming soon"}
              </small>
            </form>
          </>
        ) : null}

        {view === "orders" ? (
          <div className="portal-support-drawer__scroll">
            <SupportOrderPicker
              locale={locale}
              open
              selected={relatedOrder}
              commerceClient={orderClients?.commerceClient ?? null}
              rechargeClient={orderClients?.rechargeClient ?? null}
              sessionRef={orderClients?.sessionRef ?? sessionRef}
              onSelect={(order) => {
                setRelatedOrder(order);
                            if (order.kind === "recharge" || order.kind === "commerce") {
                  setCategory((current) => current ?? "subscription");
                }
                setView("chat");
                say("user", zh ? `关联订单 ${order.id}` : `Link order ${order.id}`);
                if (step === "order") advance("order", { relatedOrder: order });
                else if (editing) advance(step, { relatedOrder: order });
              }}
              onClose={() => setView("chat")}
            />
          </div>
        ) : null}

        {view === "faq" ? (
          <div className="portal-support-drawer__scroll">
            <ul className="portal-support-faq">
              {SUPPORT_FAQ_ENTRIES.map((entry) => (
                <li key={entry.questionZh}>
                  <details>
                    <summary>
                      <span>{zh ? entry.questionZh : entry.questionEn}</span>
                      <ChevronDown aria-hidden="true" />
                    </summary>
                    <p>{zh ? entry.answerZh : entry.answerEn}</p>
                    {entry.linkView && onNavigate ? (
                      <button type="button" className="portal-support-link-btn"
                        onClick={() => onNavigate(entry.linkView!)}>
                        {zh ? entry.linkZh : entry.linkEn}
                      </button>
                    ) : null}
                  </details>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {view === "tickets" ? (
          <div className="portal-support-drawer__scroll">
            {detail || detailLoading || detailFailure ? (
              <div className="portal-support-detail-card">
                <div className="portal-ticket-detail__bar">
                  <button type="button" className="portal-ticket-btn portal-ticket-btn--secondary"
                    onClick={() => {
                      detailIdRef.current = null;
                      setDetail(null);
                      setDetailFailure(null);
                      void loadTickets(ticketQuery);
                    }}>
                    <ArrowLeft aria-hidden="true" />
                    {zh ? "返回工单列表" : "Back to tickets"}
                  </button>
                  {detail ? (
                    <button type="button" className="portal-ticket-btn portal-ticket-btn--secondary"
                      onClick={() => void loadDetail(detail.request.id, false)}>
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
                    <div className="portal-support-detail-head">
                      <h3>{detail.request.title ?? supportCategoryLabel(detail.request.category, zh)}</h3>
                      <span className="portal-ticket-status" data-status={detail.request.status}>
                        {supportStatusLabel(detail.request.status, zh)}
                      </span>
                    </div>
                    <p className="portal-support-hint">
                      {detail.request.id}
                      {detail.request.relatedOrderId
                        ? ` · ${zh ? "关联订单" : "Order"} ${detail.request.relatedOrderId}`
                        : ""}
                      {` · ${formatTime(detail.request.updatedAt, zh)}`}
                    </p>
                    <ol className="portal-ticket-messages">
                      {detail.messages.map((item) => (
                        <li key={item.id}
                          className={item.authorRole === "user"
                            ? "portal-ticket-message portal-ticket-message--user"
                            : "portal-ticket-message portal-ticket-message--agent"}>
                          <span className="portal-ticket-message__who">
                            {item.authorRole === "user" ? (zh ? "我" : "Me") : (zh ? "客服" : "Support")}
                            <small>{formatTime(item.createdAt, zh)}</small>
                          </span>
                          <p>{item.body}</p>
                        </li>
                      ))}
                    </ol>
                    <form className="portal-ticket-form" onSubmit={submitReply}>
                      <label className="portal-ticket-field" htmlFor="portal-support-drawer-reply">
                        <span>{detail.request.status === "WAITING_USER"
                          ? (zh ? "补充信息" : "Add information")
                          : (zh ? "回复客服" : "Reply")}</span>
                        <textarea
                          id="portal-support-drawer-reply"
                          value={reply}
                          onChange={(event) => setReply(event.target.value)}
                          maxLength={2000}
                          placeholder={zh ? "补充信息或回复客服（6–1200 字）" : "Add details or reply (6–1200 characters)"}
                        />
                      </label>
                      <div className="portal-ticket-form__foot">
                        <small>{[...foldSupportMessage(reply)].length} / 1200</small>
                        <button type="submit" className="portal-ticket-btn portal-ticket-btn--primary"
                          disabled={replying || !isValidSupportMessage(reply)}>
                          <Send aria-hidden="true" />
                          {replying ? (zh ? "发送中…" : "Sending…") : (zh ? "发送回复" : "Send reply")}
                        </button>
                      </div>
                    </form>
                  </>
                ) : null}
              </div>
            ) : (
              <section aria-label={zh ? "我的工单" : "My tickets"}>
                <form
                  className="portal-support-search"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void loadTickets(ticketQuery);
                  }}
                >
                  <input
                    type="search"
                    value={ticketQuery}
                    onChange={(event) => setTicketQuery(event.target.value)}
                    placeholder={zh ? "搜索编号或标题" : "Search by number or title"}
                    aria-label={zh ? "搜索工单" : "Search tickets"}
                  />
                  <button type="submit" className="portal-ticket-btn portal-ticket-btn--secondary">
                    {zh ? "搜索" : "Search"}
                  </button>
                  <button type="button" className="portal-ticket-btn portal-ticket-btn--secondary"
                    disabled={ticketsLoading}
                    onClick={() => void loadTickets(ticketQuery)}>
                    <RefreshCw aria-hidden="true" className={ticketsLoading ? "portal-support-spin" : undefined} />
                    {zh ? "刷新" : "Refresh"}
                  </button>
                </form>
                {ticketsFailure ? (
                  <p className="portal-ticket-notice portal-ticket-notice--error" role="alert">
                    {failureCopy(ticketsFailure, zh)}
                  </p>
                ) : null}
                {ticketsLoading && tickets.length === 0 ? (
                  <p className="portal-ticket-notice" role="status">{zh ? "正在加载工单…" : "Loading tickets…"}</p>
                ) : null}
                {ticketsLoaded && tickets.length === 0 && !ticketsFailure ? (
                  <p className="portal-ticket-notice" role="status">
                    {zh ? "暂无工单。遇到问题时回到对话提交，客服会在这里回复。" : "No tickets yet. Submit one from the chat and replies will appear here."}
                  </p>
                ) : null}
                <ul className="portal-support-ticket-list">
                  {tickets.map((ticket) => (
                    <li key={ticket.id}>
                      <button type="button" className="portal-support-ticket-item"
                        onClick={() => openTicket(ticket.id)}>
                        <span className="portal-support-ticket-item__main">
                          <strong>{ticket.title ?? supportCategoryLabel(ticket.category, zh)}</strong>
                          <small>{ticket.id} · {formatTime(ticket.updatedAt, zh)}</small>
                        </span>
                        <span className="portal-ticket-status" data-status={ticket.status}>
                          {supportStatusLabel(ticket.status, zh)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
