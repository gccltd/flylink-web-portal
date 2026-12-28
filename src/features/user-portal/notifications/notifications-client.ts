import { createPortalBrowserFetch } from "../portal-browser-session";
import {
  PORTAL_NOTIFICATION_LIMIT,
  type PortalNotification,
  type PortalNotificationPage,
} from "./portal-notifications";

// Server-backed notification center client (2026-12-28). Like the
// support client, the browser calls same-origin /api/portal/
// notifications* paths; in Cognito mode the gate fetch in
// user-portal-http.ts maps them to the BFF read/write surface
// (/api/read|write/v1/me/notifications*), and the Vercel portal proxy
// forwards those to the relay user surface
// (agent-control.flinkvpn.com/api/me/notifications* -> Worker
// /v1/me/notifications*), the same route shape as support requests.
// platform=web makes the backend include the windows + macos version
// entries so the web bell can offer the desktop download.

export type PortalNotificationsClient = {
  list(input: {
    sessionRef: string;
    limit?: number;
    cursor?: string | null;
    signal?: AbortSignal;
  }): Promise<PortalNotificationPage>;
  unreadCount(input: {
    sessionRef: string;
    signal?: AbortSignal;
  }): Promise<number>;
  markRead(input: {
    sessionRef: string;
    notificationId: string;
    signal?: AbortSignal;
  }): Promise<number>;
  markAllRead(input: {
    sessionRef: string;
    signal?: AbortSignal;
  }): Promise<number>;
};

export class PortalNotificationsClientError extends Error {
  readonly code: "invalid_input" | "invalid_session" | "not_enabled" | "request_failed" | "request_aborted";

  constructor(code: PortalNotificationsClientError["code"]) {
    super("Portal notifications request failed.");
    this.name = "PortalNotificationsClientError";
    this.code = code;
  }
}

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 262_144;
const SESSION_REFERENCE = /^[a-z][a-z0-9_]{2,95}$/u;
const NOTIFICATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;
const CURSOR = /^[A-Za-z0-9_-]{1,512}$/u;

function failed(): never {
  throw new PortalNotificationsClientError("request_failed");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function optionalString(value: unknown, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > maxLength) return failed();
  return value;
}

function requiredString(value: unknown, maxLength: number): string {
  const parsed = optionalString(value, maxLength);
  if (parsed === null) return failed();
  return parsed;
}

function unreadCountOf(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) return failed();
  return value as number;
}

function notificationProjection(value: unknown): PortalNotification {
  if (!isRecord(value)) return failed();
  const id = requiredString(value.id, 128);
  if (!NOTIFICATION_ID.test(id)) return failed();
  const createdAtMs = value.createdAtMs;
  if (!Number.isSafeInteger(createdAtMs) || (createdAtMs as number) < 0) return failed();
  if (typeof value.read !== "boolean") return failed();
  const versionCode = value.versionCode;
  if (versionCode !== undefined && versionCode !== null
      && (!Number.isSafeInteger(versionCode) || (versionCode as number) < 0)) {
    return failed();
  }
  return {
    id,
    kind: requiredString(value.kind, 64),
    titleZh: requiredString(value.titleZh, 300),
    titleEn: requiredString(value.titleEn, 300),
    bodyZh: requiredString(value.bodyZh, 2000),
    bodyEn: requiredString(value.bodyEn, 2000),
    actionType: optionalString(value.actionType, 64),
    actionRef: optionalString(value.actionRef, 256),
    actionUrl: optionalString(value.actionUrl, 2048),
    appVersion: optionalString(value.appVersion, 64),
    versionCode: typeof versionCode === "number" ? versionCode : null,
    downloadUrl: optionalString(value.downloadUrl, 2048),
    createdAtMs: createdAtMs as number,
    read: value.read,
  };
}

export function createPortalNotificationsClient(
  options: { fetchFn?: typeof fetch } = {},
): PortalNotificationsClient {
  const fetchFn = createPortalBrowserFetch(options.fetchFn ?? fetch);

  async function request(
    path: string,
    init: { method: "GET" | "POST"; sessionRef: string },
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (signal?.aborted) throw new PortalNotificationsClientError("request_aborted");
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS);
    try {
      const headers = new Headers({
        "X-Portal-Session": init.sessionRef,
        Accept: "application/json",
      });
      if (init.method === "POST") {
        headers.set("Content-Type", "application/json");
        // Marking read is naturally idempotent server-side; a fresh
        // key per attempt satisfies the BFF write surface without
        // ever double-applying anything.
        headers.set("Idempotency-Key", `notifications-${crypto.randomUUID()}`);
      }
      const response = await fetchFn(path, {
        method: init.method,
        headers,
        // The view parameters ride the body: read-all only marks rows
        // visible in this platform view (platform=web includes the
        // windows/macos version entries), so omitting it would leave
        // version entries unread and skew the count.
        body: init.method === "POST" ? JSON.stringify({ platform: "web" }) : undefined,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        throw new PortalNotificationsClientError(
          signal?.aborted ? "request_aborted" : "request_failed");
      }
      if (response.redirected || !Number.isSafeInteger(response.status)
          || response.status < 100 || response.status > 599) return failed();
      const text = await response.text();
      if (typeof text !== "string"
          || new TextEncoder().encode(text).length > MAX_RESPONSE_BYTES) return failed();
      let body: unknown = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
      if (response.status >= 200 && response.status < 300) return body;
      if (response.status === 401) {
        throw new PortalNotificationsClientError("invalid_session");
      }
      // 404/503: the notification route is not wired/enabled yet.
      // Present as not enabled so the bell keeps its last known state
      // instead of inventing an empty/unread feed.
      if (response.status === 404 || response.status === 503) {
        throw new PortalNotificationsClientError("not_enabled");
      }
      return failed();
    } catch (error) {
      if (signal?.aborted) throw new PortalNotificationsClientError("request_aborted");
      if (error instanceof PortalNotificationsClientError) throw error;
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

  function requireSession(sessionRef: string): void {
    if (!validSession(sessionRef)) {
      throw new PortalNotificationsClientError("invalid_input");
    }
  }

  return {
    async list(input) {
      requireSession(input.sessionRef);
      const limit = input.limit ?? PORTAL_NOTIFICATION_LIMIT;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw new PortalNotificationsClientError("invalid_input");
      }
      const params = new URLSearchParams({ limit: String(limit), platform: "web" });
      if (input.cursor !== undefined && input.cursor !== null) {
        if (!CURSOR.test(input.cursor)) {
          throw new PortalNotificationsClientError("invalid_input");
        }
        params.set("cursor", input.cursor);
      }
      const body = await request(
        `/api/portal/notifications?${params.toString()}`,
        { method: "GET", sessionRef: input.sessionRef },
        input.signal,
      );
      if (!isRecord(body) || !Array.isArray(body.notifications)) return failed();
      const nextCursor = body.nextCursor;
      if (nextCursor !== null && nextCursor !== undefined
          && (typeof nextCursor !== "string" || !CURSOR.test(nextCursor))) {
        return failed();
      }
      return {
        notifications: body.notifications.map(notificationProjection),
        nextCursor: typeof nextCursor === "string" ? nextCursor : null,
        unreadCount: unreadCountOf(body.unreadCount),
      };
    },
    async unreadCount(input) {
      requireSession(input.sessionRef);
      const body = await request(
        "/api/portal/notifications/unread-count?platform=web",
        { method: "GET", sessionRef: input.sessionRef },
        input.signal,
      );
      if (!isRecord(body)) return failed();
      return unreadCountOf(body.unreadCount);
    },
    async markRead(input) {
      requireSession(input.sessionRef);
      if (!NOTIFICATION_ID.test(input.notificationId)) {
        throw new PortalNotificationsClientError("invalid_input");
      }
      const body = await request(
        `/api/portal/notifications/${input.notificationId}/read`,
        { method: "POST", sessionRef: input.sessionRef },
        input.signal,
      );
      if (!isRecord(body) || body.ok !== true) return failed();
      return unreadCountOf(body.unreadCount);
    },
    async markAllRead(input) {
      requireSession(input.sessionRef);
      const body = await request(
        "/api/portal/notifications/read-all",
        { method: "POST", sessionRef: input.sessionRef },
        input.signal,
      );
      if (!isRecord(body) || body.ok !== true) return failed();
      return unreadCountOf(body.unreadCount);
    },
  };
}
