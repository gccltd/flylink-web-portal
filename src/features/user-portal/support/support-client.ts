import { createPortalBrowserFetch } from "../portal-browser-session";
import type { PortalSupportCategory } from "../user-portal-types";

// Support Center user entry (2026-12-12). The browser calls same-origin
// /api/portal/support-requests* paths; in Cognito mode the gate fetch in
// user-portal-http.ts maps them to the BFF read/write surface
// (/api/read|write/v1/me/support-requests*), and the Vercel portal proxy
// forwards those to the deployed relay user surface
// (agent-control.flinkvpn.com/api/me/support-requests* -> Worker
// /v1/me/support-requests*). Contract (main repo PR #1116): create
// accepts category/message plus optional clientTarget/title (6-100)/
// platform/urgency/contactEmail; reply body is exactly {message};
// both writes require an Idempotency-Key; messages are 6-1200
// characters after whitespace folding. List filtering is sent as
// status/category/q query parameters (pending final alignment with
// the parallel backend follow-up).

export const SUPPORT_TICKET_ID_PATTERN = /^supt_[a-z0-9]+_[a-z0-9]{6}$/u;
export const SUPPORT_CATEGORIES = [
  "subscription",
  "client_import",
  "account_security",
  "other",
] as const satisfies readonly PortalSupportCategory[];
export const SUPPORT_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING_USER",
  "RESOLVED",
  "CLOSED",
] as const;

export const SUPPORT_PLATFORMS = ["windows", "macos", "android", "ios", "other"] as const;
export const SUPPORT_URGENCIES = ["general", "urgent", "critical"] as const;

export type PortalSupportStatus = (typeof SUPPORT_STATUSES)[number];
export type PortalSupportClientTarget = "clash" | "karing";
export type PortalSupportPlatform = (typeof SUPPORT_PLATFORMS)[number];
export type PortalSupportUrgency = (typeof SUPPORT_URGENCIES)[number];

export type PortalSupportRelatedOrderKind = "commerce" | "recharge";

/** Compact related-order projection resolved by the Worker (0024). */
export type PortalSupportRelatedOrder = {
  id: string;
  kind: PortalSupportRelatedOrderKind;
  status: string;
  amountUnits?: number;
  amountMinor?: number;
  currency?: string;
  expectedPaidCoinUnits?: number;
  createdAt: string;
};

export type PortalSupportTicket = {
  id: string;
  category: PortalSupportCategory;
  clientTarget: PortalSupportClientTarget;
  status: PortalSupportStatus;
  /** Null on the create response, which does not project assignment. */
  assigned: boolean | null;
  messageLength: number;
  submittedAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
  subscriptionRequestRef: string | null;
  /** Null on tickets created before the title field existed. */
  title: string | null;
  platform: PortalSupportPlatform | null;
  urgency: PortalSupportUrgency;
  contactEmail: string | null;
  /** Related order link (0024); null on unlinked / pre-0024 tickets. */
  relatedOrderId: string | null;
  relatedOrderKind: PortalSupportRelatedOrderKind | null;
  relatedOrder: PortalSupportRelatedOrder | null;
};

export type PortalSupportMessage = {
  id: string;
  /** "user" for the signed-in user; anything else is support staff. */
  authorRole: string;
  body: string;
  createdAt: string;
};

export type PortalSupportList = {
  items: PortalSupportTicket[];
  nextCursor: string | null;
  hasNext: boolean;
};

export type PortalSupportDetail = {
  request: PortalSupportTicket;
  messages: PortalSupportMessage[];
  nextCursor: string | null;
  hasNext: boolean;
};

export type PortalSupportCreateResult = {
  request: PortalSupportTicket;
  replayed: boolean;
};

export type PortalSupportReplyResult = {
  message: PortalSupportMessage;
  request: { id: string; status: PortalSupportStatus; updatedAt: string };
  reopened: boolean;
  replayed: boolean;
};

export type PortalSupportCreateInput = {
  sessionRef: string;
  category: PortalSupportCategory;
  message: string;
  clientTarget?: PortalSupportClientTarget;
  title?: string;
  platform?: PortalSupportPlatform;
  urgency?: PortalSupportUrgency;
  contactEmail?: string;
  relatedOrderId?: string;
  relatedOrderKind?: PortalSupportRelatedOrderKind;
  idempotencyKey: string;
  signal?: AbortSignal;
};

export type PortalAssistantMessageInput = {
  role: "user" | "assistant";
  text: string;
};

export type PortalSupportClient = {
  /** AI assistant chat: returns the raw SSE Response for streaming. */
  respondAssistant?(input: {
    sessionRef: string;
    messages: PortalAssistantMessageInput[];
    signal?: AbortSignal;
  }): Promise<Response>;
  create(input: PortalSupportCreateInput): Promise<PortalSupportCreateResult>;
  list(input: {
    sessionRef: string;
    limit?: number;
    cursor?: string | null;
    status?: PortalSupportStatus;
    category?: PortalSupportCategory;
    q?: string;
    signal?: AbortSignal;
  }): Promise<PortalSupportList>;
  detail(input: {
    sessionRef: string;
    ticketId: string;
    limit?: number;
    cursor?: string | null;
    signal?: AbortSignal;
  }): Promise<PortalSupportDetail>;
  reply(input: {
    sessionRef: string;
    ticketId: string;
    message: string;
    idempotencyKey: string;
    signal?: AbortSignal;
  }): Promise<PortalSupportReplyResult>;
};

export type PortalSupportErrorCode =
  | "invalid_input"
  | "related_order_not_found"
  | "not_found"
  | "state_conflict"
  | "rate_limited"
  | "not_enabled"
  | "invalid_session"
  | "request_failed"
  | "request_aborted";

export class PortalSupportClientError extends Error {
  readonly code: PortalSupportErrorCode;
  readonly retryable: boolean;
  readonly retryAfterSeconds: number | null;

  constructor(code: PortalSupportErrorCode, retryable: boolean, retryAfterSeconds: number | null = null) {
    super("Portal support request failed.");
    this.name = "PortalSupportClientError";
    this.code = code;
    this.retryable = retryable;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 262_144;
const SESSION_REFERENCE = /^[a-z][a-z0-9_]{2,95}$/u;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{16,128}$/u;
const MESSAGE_ID = /^supm_[a-z0-9]+_[a-z0-9]{6}$/u;
const CURSOR = /^[A-Za-z0-9_-]{1,512}$/u;
const UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

export function foldSupportMessage(message: string): string {
  return message.replace(/\s+/gu, " ").trim();
}

export function isValidSupportMessage(message: unknown): message is string {
  if (typeof message !== "string") return false;
  const length = [...foldSupportMessage(message)].length;
  return length >= 6 && length <= 1200;
}

export function isValidSupportTitle(title: unknown): title is string {
  if (typeof title !== "string") return false;
  const length = [...foldSupportMessage(title)].length;
  return length >= 6 && length <= 100;
}

const CONTACT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

export function isValidSupportContactEmail(email: unknown): email is string {
  return typeof email === "string" && email.trim() === email
    && email.length <= 254 && CONTACT_EMAIL.test(email);
}

function failed(): never {
  throw new PortalSupportClientError("request_failed", true);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

function timestamp(value: unknown): string {
  if (typeof value !== "string" || !UTC_TIMESTAMP.test(value)
      || !Number.isFinite(Date.parse(value))
      || new Date(value).toISOString() !== value) return failed();
  return value;
}

function ticketProjection(value: unknown): PortalSupportTicket {
  if (!isRecord(value)) return failed();
  if (typeof value.id !== "string" || !SUPPORT_TICKET_ID_PATTERN.test(value.id)
      || !(SUPPORT_CATEGORIES as readonly string[]).includes(value.category as string)
      || (value.clientTarget !== "clash" && value.clientTarget !== "karing")
      || !(SUPPORT_STATUSES as readonly string[]).includes(value.status as string)
      || !Number.isSafeInteger(value.messageLength)
      || (value.messageLength as number) < 0
      || (value.assigned !== undefined && typeof value.assigned !== "boolean")
      || (value.subscriptionRequestRef !== undefined
        && value.subscriptionRequestRef !== null
        && (typeof value.subscriptionRequestRef !== "string"
          || value.subscriptionRequestRef.length > 128))
      || (value.title !== undefined && value.title !== null
        && !isValidSupportTitle(value.title))
      || (value.platform !== undefined && value.platform !== null
        && !(SUPPORT_PLATFORMS as readonly string[]).includes(value.platform as string))
      || (value.urgency !== undefined
        && !(SUPPORT_URGENCIES as readonly string[]).includes(value.urgency as string))
      || (value.contactEmail !== undefined && value.contactEmail !== null
        && !isValidSupportContactEmail(value.contactEmail))
      || (value.relatedOrderId !== undefined && value.relatedOrderId !== null
        && !isValidRelatedOrderId(value.relatedOrderId))
      || (value.relatedOrderKind !== undefined && value.relatedOrderKind !== null
        && value.relatedOrderKind !== "commerce" && value.relatedOrderKind !== "recharge")) {
    return failed();
  }
  return {
    id: value.id,
    category: value.category as PortalSupportCategory,
    clientTarget: value.clientTarget,
    status: value.status as PortalSupportStatus,
    assigned: typeof value.assigned === "boolean" ? value.assigned : null,
    messageLength: value.messageLength as number,
    submittedAt: timestamp(value.submittedAt),
    updatedAt: timestamp(value.updatedAt),
    lastMessageAt: value.lastMessageAt === undefined || value.lastMessageAt === null
      ? null : timestamp(value.lastMessageAt),
    subscriptionRequestRef: typeof value.subscriptionRequestRef === "string"
      ? value.subscriptionRequestRef : null,
    title: typeof value.title === "string" ? value.title : null,
    platform: typeof value.platform === "string"
      ? value.platform as PortalSupportPlatform : null,
    urgency: typeof value.urgency === "string"
      ? value.urgency as PortalSupportUrgency : "general",
    contactEmail: typeof value.contactEmail === "string" ? value.contactEmail : null,
    relatedOrderId: typeof value.relatedOrderId === "string" ? value.relatedOrderId : null,
    relatedOrderKind: value.relatedOrderKind === "commerce" || value.relatedOrderKind === "recharge"
      ? value.relatedOrderKind : null,
    relatedOrder: relatedOrderProjection(value.relatedOrder),
  };
}

const RELATED_ORDER_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

export function isValidRelatedOrderId(value: unknown): value is string {
  return typeof value === "string" && RELATED_ORDER_ID.test(value);
}

function relatedOrderProjection(value: unknown): PortalSupportRelatedOrder | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)
      || !isValidRelatedOrderId(value.id)
      || (value.kind !== "commerce" && value.kind !== "recharge")
      || typeof value.status !== "string" || !value.status || value.status.length > 64
      || typeof value.createdAt !== "string" || !value.createdAt
      || value.createdAt.length > 64) {
    return failed();
  }
  const order: PortalSupportRelatedOrder = {
    id: value.id,
    kind: value.kind,
    status: value.status,
    createdAt: value.createdAt,
  };
  for (const field of ["amountUnits", "amountMinor", "expectedPaidCoinUnits"] as const) {
    const amount = value[field];
    if (amount !== undefined) {
      if (!Number.isSafeInteger(amount) || (amount as number) < 0) return failed();
      order[field] = amount as number;
    }
  }
  if (value.currency !== undefined) {
    if (typeof value.currency !== "string" || !/^[A-Z]{3}$/u.test(value.currency)) {
      return failed();
    }
    order.currency = value.currency;
  }
  return order;
}

function messageProjection(value: unknown): PortalSupportMessage {
  if (!isRecord(value)) return failed();
  if (typeof value.id !== "string" || !MESSAGE_ID.test(value.id)
      || typeof value.authorRole !== "string" || !value.authorRole
      || value.authorRole.length > 64
      || typeof value.body !== "string" || !value.body
      || [...value.body].length > 1200) {
    return failed();
  }
  return {
    id: value.id,
    authorRole: value.authorRole,
    body: value.body,
    createdAt: timestamp(value.createdAt),
  };
}

function pageProjection(body: unknown): { nextCursor: string | null; hasNext: boolean } {
  if (!isRecord(body) || typeof body.hasNext !== "boolean"
      || (body.nextCursor !== null
        && (typeof body.nextCursor !== "string" || !CURSOR.test(body.nextCursor)))) {
    return failed();
  }
  return { nextCursor: body.nextCursor as string | null, hasNext: body.hasNext };
}

function errorCodeOf(body: unknown): string | null {
  if (!isRecord(body)) return null;
  const error = body.error;
  if (typeof error === "string") return error;
  if (isRecord(error) && typeof error.code === "string") return error.code;
  return null;
}

type Operation = "create" | "list" | "detail" | "reply";

export function createPortalSupportClient(options: { fetchFn?: typeof fetch } = {}): PortalSupportClient {
  const fetchFn = createPortalBrowserFetch(options.fetchFn ?? fetch);

  async function request(
    operation: Operation,
    path: string,
    init: { method: "GET" | "POST"; sessionRef: string; body?: Record<string, string>; idempotencyKey?: string },
    signal?: AbortSignal,
  ): Promise<{ status: number; body: unknown }> {
    if (signal?.aborted) throw new PortalSupportClientError("request_aborted", false);
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS);
    try {
      const headers = new Headers({
        "X-Portal-Session": init.sessionRef,
        Accept: "application/json",
      });
      if (init.body) headers.set("Content-Type", "application/json");
      if (init.idempotencyKey) headers.set("Idempotency-Key", init.idempotencyKey);
      const response = await fetchFn(path, {
        method: init.method,
        headers,
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        throw new PortalSupportClientError(
          signal?.aborted ? "request_aborted" : "request_failed", !signal?.aborted);
      }
      if (response.redirected || !Number.isSafeInteger(response.status)
          || response.status < 100 || response.status > 599) return failed();
      const text = await response.text();
      if (typeof text !== "string"
          || new TextEncoder().encode(text).length > MAX_RESPONSE_BYTES) return failed();
      let body: unknown = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
      if (response.status >= 200 && response.status < 300) {
        return { status: response.status, body };
      }
      const code = errorCodeOf(body);
      if (response.status === 401) {
        throw new PortalSupportClientError("invalid_session", false);
      }
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after"));
        throw new PortalSupportClientError(
          "rate_limited", true,
          Number.isSafeInteger(retryAfter) && retryAfter > 0 && retryAfter <= 3600
            ? retryAfter : null);
      }
      // 503 = Worker support write gate off (or a transient authority
      // refusal); 403 portal_write_not_enabled = a proxy without the
      // support write surface. Both present as not enabled / try later,
      // never with internal detail.
      if (response.status === 503
          || (response.status === 403 && code === "portal_write_not_enabled")) {
        throw new PortalSupportClientError("not_enabled", false);
      }
      if (response.status === 404) {
        // Detail/reply 404 is the unified not-found (missing or not
        // owned). Create/list 404 means the route is not wired yet.
        throw new PortalSupportClientError(
          operation === "detail" || operation === "reply" ? "not_found" : "not_enabled",
          false);
      }
      if (response.status === 409) {
        throw new PortalSupportClientError("state_conflict", false);
      }
      if (response.status === 400) {
        // related_order_not_found: the referenced order does not exist
        // for this account (missing and cross-account are identical).
        throw new PortalSupportClientError(
          code === "related_order_not_found" ? "related_order_not_found" : "invalid_input",
          false);
      }
      return failed();
    } catch (error) {
      if (signal?.aborted) throw new PortalSupportClientError("request_aborted", false);
      if (error instanceof PortalSupportClientError) throw error;
      return failed();
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
    }
  }

  function validSession(sessionRef: unknown): sessionRef is string {
    return typeof sessionRef === "string"
      && sessionRef.trim() === sessionRef
      && SESSION_REFERENCE.test(sessionRef);
  }

  function validLimit(limit: number | undefined): number {
    if (limit === undefined) return 20;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new PortalSupportClientError("invalid_input", false);
    }
    return limit;
  }

  function query(
    limit: number,
    cursor: string | null | undefined,
    filters?: { status?: PortalSupportStatus; category?: PortalSupportCategory; q?: string },
  ): string {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor !== undefined && cursor !== null) {
      if (!CURSOR.test(cursor)) throw new PortalSupportClientError("invalid_input", false);
      params.set("cursor", cursor);
    }
    if (filters?.status !== undefined) {
      if (!(SUPPORT_STATUSES as readonly string[]).includes(filters.status)) {
        throw new PortalSupportClientError("invalid_input", false);
      }
      params.set("status", filters.status);
    }
    if (filters?.category !== undefined) {
      if (!(SUPPORT_CATEGORIES as readonly string[]).includes(filters.category)) {
        throw new PortalSupportClientError("invalid_input", false);
      }
      params.set("category", filters.category);
    }
    if (filters?.q !== undefined) {
      const q = filters.q.trim();
      if (!q || [...q].length > 100 || [...q].some((ch) => { const code = ch.codePointAt(0) ?? 0; return code < 32 || code === 127; })) {
        throw new PortalSupportClientError("invalid_input", false);
      }
      params.set("q", q);
    }
    return `?${params.toString()}`;
  }

  return {
    async respondAssistant(input) {
      if (!input || !validSession(input.sessionRef)
          || !Array.isArray(input.messages)
          || input.messages.length < 1 || input.messages.length > 20
          || input.messages.some((message) => !message
            || (message.role !== "user" && message.role !== "assistant")
            || typeof message.text !== "string"
            || [...message.text.trim()].length < 1
            || [...message.text.trim()].length > 2000)
          || input.messages[input.messages.length - 1].role !== "user") {
        throw new PortalSupportClientError("invalid_input", false);
      }
      // Raw streaming response: the assistant adapter parses SSE.
      // In Cognito mode the gate fetch maps this same-origin path to
      // the BFF write surface with the Bearer <redacted> no account
      // identifier and no Idempotency-Key are sent.
      return fetchFn("/api/portal/support-assistant/respond", {
        method: "POST",
        headers: new Headers({
          "X-Portal-Session": input.sessionRef,
          Accept: "text/event-stream",
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({
          messages: input.messages.map((message) => ({
            role: message.role,
            text: message.text.trim(),
          })),
        }),
        signal: input.signal,
      });
    },

    async create(input) {
      if (!input || !validSession(input.sessionRef)
          || !(SUPPORT_CATEGORIES as readonly string[]).includes(input.category)
          || !isValidSupportMessage(input.message)
          || (input.clientTarget !== undefined
            && input.clientTarget !== "clash" && input.clientTarget !== "karing")
          || (input.title !== undefined && !isValidSupportTitle(input.title))
          || (input.platform !== undefined
            && !(SUPPORT_PLATFORMS as readonly string[]).includes(input.platform))
          || (input.urgency !== undefined
            && !(SUPPORT_URGENCIES as readonly string[]).includes(input.urgency))
          || (input.contactEmail !== undefined
            && !isValidSupportContactEmail(input.contactEmail))
          || (input.relatedOrderId !== undefined
            && !isValidRelatedOrderId(input.relatedOrderId))
          || (input.relatedOrderKind !== undefined
            && input.relatedOrderKind !== "commerce"
            && input.relatedOrderKind !== "recharge")
          || (input.relatedOrderKind !== undefined
            && input.relatedOrderId === undefined)
          || typeof input.idempotencyKey !== "string"
          || !IDEMPOTENCY_KEY.test(input.idempotencyKey)) {
        throw new PortalSupportClientError("invalid_input", false);
      }
      const body: Record<string, string> = {
        category: input.category,
        message: foldSupportMessage(input.message),
      };
      if (input.clientTarget !== undefined) body.clientTarget = input.clientTarget;
      if (input.title !== undefined) body.title = foldSupportMessage(input.title);
      if (input.platform !== undefined) body.platform = input.platform;
      if (input.urgency !== undefined) body.urgency = input.urgency;
      if (input.contactEmail !== undefined) body.contactEmail = input.contactEmail;
      if (input.relatedOrderId !== undefined) body.relatedOrderId = input.relatedOrderId;
      if (input.relatedOrderKind !== undefined) body.relatedOrderKind = input.relatedOrderKind;
      const { body: payload } = await request("create", "/api/portal/support-requests", {
        method: "POST",
        sessionRef: input.sessionRef,
        body,
        idempotencyKey: input.idempotencyKey,
      }, input.signal);
      if (!isRecord(payload)) return failed();
      return {
        request: ticketProjection(payload.request),
        replayed: payload["idempotency-replayed"] === true,
      };
    },

    async list(input) {
      if (!input || !validSession(input.sessionRef)) {
        throw new PortalSupportClientError("invalid_input", false);
      }
      const path = `/api/portal/support-requests${query(validLimit(input.limit), input.cursor, input)}`;
      const { body } = await request("list", path, {
        method: "GET",
        sessionRef: input.sessionRef,
      }, input.signal);
      if (!isRecord(body) || !Array.isArray(body.items)) return failed();
      return {
        items: body.items.map((item) => ticketProjection(item)),
        ...pageProjection(body),
      };
    },

    async detail(input) {
      if (!input || !validSession(input.sessionRef)
          || typeof input.ticketId !== "string"
          || !SUPPORT_TICKET_ID_PATTERN.test(input.ticketId)) {
        throw new PortalSupportClientError("invalid_input", false);
      }
      const path = `/api/portal/support-requests/${input.ticketId}${query(validLimit(input.limit), input.cursor)}`;
      const { body } = await request("detail", path, {
        method: "GET",
        sessionRef: input.sessionRef,
      }, input.signal);
      if (!isRecord(body) || !Array.isArray(body.messages)) return failed();
      return {
        request: ticketProjection(body.request),
        messages: body.messages.map((message) => messageProjection(message)),
        ...pageProjection(body),
      };
    },

    async reply(input) {
      if (!input || !validSession(input.sessionRef)
          || typeof input.ticketId !== "string"
          || !SUPPORT_TICKET_ID_PATTERN.test(input.ticketId)
          || !isValidSupportMessage(input.message)
          || typeof input.idempotencyKey !== "string"
          || !IDEMPOTENCY_KEY.test(input.idempotencyKey)) {
        throw new PortalSupportClientError("invalid_input", false);
      }
      const { body } = await request(
        "reply",
        `/api/portal/support-requests/${input.ticketId}/messages`,
        {
          method: "POST",
          sessionRef: input.sessionRef,
          body: { message: foldSupportMessage(input.message) },
          idempotencyKey: input.idempotencyKey,
        },
        input.signal,
      );
      if (!isRecord(body) || !isRecord(body.request)) return failed();
      const raw = body.request;
      if (typeof raw.id !== "string" || !SUPPORT_TICKET_ID_PATTERN.test(raw.id)
          || !(SUPPORT_STATUSES as readonly string[]).includes(raw.status as string)) {
        return failed();
      }
      return {
        message: messageProjection(body.message),
        request: {
          id: raw.id,
          status: raw.status as PortalSupportStatus,
          updatedAt: timestamp(raw.updatedAt),
        },
        reopened: body.reopened === true,
        replayed: body["idempotency-replayed"] === true,
      };
    },
  };
}
