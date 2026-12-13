import { expect, test, vi } from "vitest";
import {
  createPortalSupportClient,
  PortalSupportClientError,
} from "../features/user-portal/support/support-client";
import { createHttpUserPortalClient } from "../features/user-portal/user-portal-http";

const SESSION = "cognito_read_only";
const TICKET_ID = "supt_abc123_def456";
const KEY = "support-1234567890abcdef";

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function ticketBody(overrides: Record<string, unknown> = {}) {
  return {
    id: TICKET_ID,
    category: "client_import",
    clientTarget: "clash",
    status: "OPEN",
    messageProvided: true,
    messageLength: 12,
    submittedAt: "2026-12-12T00:00:00.000Z",
    updatedAt: "2026-12-12T00:00:00.000Z",
    title: "导入订阅后一直连不上",
    platform: "windows",
    urgency: "urgent",
    contactEmail: "mock@example.com",
    safety: { noRawMessageReturned: true },
    ...overrides,
  };
}

function clientWith(response: Response) {
  const fetchFn = vi.fn(async () => response);
  return { fetchFn, client: createPortalSupportClient({ fetchFn: fetchFn as never }) };
}

test("create posts exactly the contract keys with the idempotency key", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(201, { request: ticketBody() }));
  const result = await client.create({
    sessionRef: SESSION,
    category: "client_import",
    message: "  导入订阅后\n一直连不上  ",
    clientTarget: "clash",
    title: "导入订阅后一直连不上",
    platform: "windows",
    urgency: "urgent",
    contactEmail: "mock@example.com",
    idempotencyKey: KEY,
  });
  expect(result.request).toMatchObject({
    id: TICKET_ID, status: "OPEN", assigned: null,
    title: "导入订阅后一直连不上", platform: "windows",
    urgency: "urgent", contactEmail: "mock@example.com",
  });
  expect(result.replayed).toBe(false);
  const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("/api/portal/support-requests");
  expect(JSON.parse(String(init.body))).toEqual({
    category: "client_import",
    message: "导入订阅后 一直连不上",
    clientTarget: "clash",
    title: "导入订阅后一直连不上",
    platform: "windows",
    urgency: "urgent",
    contactEmail: "mock@example.com",
  });
  expect(new Headers(init.headers).get("idempotency-key")).toBe(KEY);
});

test("list sends limit/cursor and parses summaries; old tickets default new fields", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(200, {
    items: [ticketBody({ assigned: true, lastMessageAt: "2026-12-12T01:00:00.000Z" })],
    nextCursor: "Y3Vyc29y",
    hasNext: true,
  }));
  const page = await client.list({ sessionRef: SESSION, limit: 20, cursor: "cHJldg" });
  expect(page.items[0]).toMatchObject({ id: TICKET_ID, assigned: true });
  expect(page.hasNext).toBe(true);
  const [url] = fetchFn.mock.calls[0] as unknown as [string];
  expect(url).toBe("/api/portal/support-requests?limit=20&cursor=cHJldg");

  const old = clientWith(jsonResponse(200, {
    items: [ticketBody({ title: null, platform: null, urgency: "general", contactEmail: null })],
    nextCursor: null,
    hasNext: false,
  }));
  const oldPage = await old.client.list({ sessionRef: SESSION });
  expect(oldPage.items[0]).toMatchObject({
    title: null, platform: null, urgency: "general", contactEmail: null,
  });
});

test("list sends status/category/q filters as query parameters", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(200, {
    items: [], nextCursor: null, hasNext: false,
  }));
  await client.list({
    sessionRef: SESSION, limit: 20,
    status: "WAITING_USER", category: "subscription", q: "supt_abc 标题",
  });
  const [url] = fetchFn.mock.calls[0] as unknown as [string];
  const params = new URLSearchParams(url.split("?")[1]);
  expect(params.get("status")).toBe("WAITING_USER");
  expect(params.get("category")).toBe("subscription");
  expect(params.get("q")).toBe("supt_abc 标题");
  await expect(client.list({ sessionRef: SESSION, q: "   " }))
    .rejects.toMatchObject({ code: "invalid_input" });
});

test("detail parses timeline messages and reply posts exactly {message}", async () => {
  const detailFetch = vi.fn(async () => jsonResponse(200, {
    request: ticketBody({ status: "WAITING_USER", assigned: true, lastMessageAt: "2026-12-12T01:00:00.000Z" }),
    messages: [
      { id: "supm_abc123_aaa111", authorRole: "user", body: "导入后连不上", createdAt: "2026-12-12T00:00:00.000Z" },
      { id: "supm_abc123_bbb222", authorRole: "support_agent", body: "请提供客户端版本", createdAt: "2026-12-12T01:00:00.000Z" },
    ],
    nextCursor: null,
    hasNext: false,
  }));
  const detailClient = createPortalSupportClient({ fetchFn: detailFetch as never });
  const detail = await detailClient.detail({ sessionRef: SESSION, ticketId: TICKET_ID });
  expect(detail.request.status).toBe("WAITING_USER");
  expect(detail.messages.map((m) => m.authorRole)).toEqual(["user", "support_agent"]);

  const { fetchFn, client } = clientWith(jsonResponse(201, {
    message: { id: "supm_abc123_ccc333", authorRole: "user", body: "版本是 1.2.3", createdAt: "2026-12-12T02:00:00.000Z" },
    request: { id: TICKET_ID, status: "IN_PROGRESS", updatedAt: "2026-12-12T02:00:00.000Z" },
  }));
  const reply = await client.reply({
    sessionRef: SESSION, ticketId: TICKET_ID, message: "版本是 1.2.3", idempotencyKey: KEY,
  });
  expect(reply.request.status).toBe("IN_PROGRESS");
  const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(`/api/portal/support-requests/${TICKET_ID}/messages`);
  expect(JSON.parse(String(init.body))).toEqual({ message: "版本是 1.2.3" });
});

test("503/429/409/404 map to distinct codes without internal detail", async () => {
  const gated = clientWith(jsonResponse(503, {
    error: { code: "support_write_not_enabled", message: "support writes are not enabled in this environment" },
  }));
  await expect(gated.client.create({
    sessionRef: SESSION, category: "other", message: "需要帮助处理一下", idempotencyKey: KEY,
  })).rejects.toMatchObject({ code: "not_enabled", retryable: false });

  const limited = clientWith(jsonResponse(429, {
    error: { code: "rate_limited", message: "rate limit exceeded" },
  }, { "retry-after": "45" }));
  await expect(limited.client.create({
    sessionRef: SESSION, category: "other", message: "需要帮助处理一下", idempotencyKey: KEY,
  })).rejects.toMatchObject({ code: "rate_limited", retryable: true, retryAfterSeconds: 45 });

  const conflict = clientWith(jsonResponse(409, {
    error: { code: "state_conflict", message: "closed support request cannot be reopened" },
  }));
  await expect(conflict.client.reply({
    sessionRef: SESSION, ticketId: TICKET_ID, message: "补充一下信息", idempotencyKey: KEY,
  })).rejects.toMatchObject({ code: "state_conflict", retryable: false });

  const missing = clientWith(jsonResponse(404, {
    error: { code: "not_found", message: "support request not found" },
  }));
  await expect(missing.client.detail({ sessionRef: SESSION, ticketId: TICKET_ID }))
    .rejects.toMatchObject({ code: "not_found", retryable: false });

  const unrelayed = clientWith(jsonResponse(404, { error: "not_found" }));
  await expect(unrelayed.client.list({ sessionRef: SESSION }))
    .rejects.toMatchObject({ code: "not_enabled", retryable: false });
});

test("short message and bad ticket id never reach the network", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(200, {}));
  await expect(client.create({
    sessionRef: SESSION, category: "other", message: "短", idempotencyKey: KEY,
  })).rejects.toBeInstanceOf(PortalSupportClientError);
  await expect(client.detail({ sessionRef: SESSION, ticketId: "nope" }))
    .rejects.toMatchObject({ code: "invalid_input" });
  expect(fetchFn).not.toHaveBeenCalled();
});

test("malformed success body fails closed instead of faking a ticket", async () => {
  const { client } = clientWith(jsonResponse(201, { request: { id: "x" } }));
  await expect(client.create({
    sessionRef: SESSION, category: "other", message: "需要帮助处理一下", idempotencyKey: KEY,
  })).rejects.toMatchObject({ code: "request_failed" });
});

test("cognito gate maps support reads/writes to the BFF surface with the caller key", async () => {
  const fetchFn = vi.fn(async () => { throw new Error("bwh_must_not_be_called"); });
  const cognitoReadFetch = vi.fn(async (path: string) => {
    if (path.startsWith("/api/read/v1/me/support-requests")) {
      return jsonResponse(200, { items: [], nextCursor: null, hasNext: false });
    }
    return jsonResponse(404, { error: "not_found" });
  });
  const cognitoWriteFetch = vi.fn(async (path: string) => {
    if (path === "/api/write/v1/me/support-requests") {
      return jsonResponse(201, { request: ticketBody() });
    }
    if (path === `/api/write/v1/me/support-requests/${TICKET_ID}/messages`) {
      return jsonResponse(201, {
        message: { id: "supm_abc123_ccc333", authorRole: "user", body: "补充信息如下", createdAt: "2026-12-12T02:00:00.000Z" },
        request: { id: TICKET_ID, status: "IN_PROGRESS", updatedAt: "2026-12-12T02:00:00.000Z" },
      });
    }
    return jsonResponse(404, { error: "not_found" });
  });
  const client = createHttpUserPortalClient({
    fetchFn: fetchFn as never,
    cognitoLoginEnabled: true,
    cognitoStoredEmail: () => "a@example.com",
    cognitoRefresh: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
    cognitoReadFetch: cognitoReadFetch as never,
    cognitoWriteFetch: cognitoWriteFetch as never,
  });

  const created = await client.support.create({
    sessionRef: SESSION, category: "client_import",
    message: "导入订阅后一直连不上", clientTarget: "clash",
    title: "导入订阅后一直连不上", platform: "windows",
    urgency: "urgent", contactEmail: "mock@example.com",
    idempotencyKey: KEY,
  });
  expect(created.request.id).toBe(TICKET_ID);
  expect(cognitoWriteFetch).toHaveBeenCalledWith(
    "/api/write/v1/me/support-requests", "tok", KEY,
    {
      category: "client_import", message: "导入订阅后一直连不上", clientTarget: "clash",
      title: "导入订阅后一直连不上", platform: "windows",
      urgency: "urgent", contactEmail: "mock@example.com",
    },
  );

  await client.support.reply({
    sessionRef: SESSION, ticketId: TICKET_ID, message: "补充信息如下", idempotencyKey: KEY,
  });
  expect(cognitoWriteFetch).toHaveBeenCalledWith(
    `/api/write/v1/me/support-requests/${TICKET_ID}/messages`, "tok", KEY,
    { message: "补充信息如下" },
  );

  await client.support.list({ sessionRef: SESSION, limit: 20 });
  expect(cognitoReadFetch).toHaveBeenCalledWith(
    "/api/read/v1/me/support-requests?limit=20", "tok",
  );
  await client.support.list({
    sessionRef: SESSION, limit: 20,
    status: "WAITING_USER", category: "subscription", q: "supt_abc",
  });
  expect(cognitoReadFetch).toHaveBeenLastCalledWith(
    "/api/read/v1/me/support-requests?limit=20&status=WAITING_USER&category=subscription&q=supt_abc",
    "tok",
  );
  expect(fetchFn).not.toHaveBeenCalled();
});

test("create carries relatedOrderId/kind and parses the related order projection", async () => {
  const { fetchFn, client } = clientWith(jsonResponse(201, {
    request: ticketBody({
      relatedOrderId: "ord-rel-1",
      relatedOrderKind: "commerce",
      relatedOrder: {
        id: "ord-rel-1", kind: "commerce", status: "captured",
        amountUnits: 300, createdAt: "2026-12-12T00:00:00.000Z",
      },
    }),
  }));
  const result = await client.create({
    sessionRef: SESSION, category: "subscription",
    message: "订单付款后没有到账", clientTarget: "clash",
    title: "订单付款后未到账",
    relatedOrderId: "ord-rel-1", relatedOrderKind: "commerce",
    idempotencyKey: KEY,
  });
  expect(result.request.relatedOrderId).toBe("ord-rel-1");
  expect(result.request.relatedOrder).toMatchObject({ id: "ord-rel-1", amountUnits: 300 });
  const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(init.body))).toMatchObject({
    relatedOrderId: "ord-rel-1", relatedOrderKind: "commerce",
  });
});

test("related_order_not_found maps distinctly; malformed link rejected locally", async () => {
  const { client } = clientWith(jsonResponse(400, { error: "related_order_not_found" }));
  await expect(client.create({
    sessionRef: SESSION, category: "subscription",
    message: "订单付款后没有到账", clientTarget: "clash",
    title: "订单付款后未到账",
    relatedOrderId: "ord-other-1", relatedOrderKind: "commerce",
    idempotencyKey: KEY,
  })).rejects.toMatchObject({ code: "related_order_not_found" });

  const { fetchFn, client: local } = clientWith(jsonResponse(201, { request: ticketBody() }));
  await expect(local.create({
    sessionRef: SESSION, category: "subscription",
    message: "订单付款后没有到账", clientTarget: "clash",
    title: "订单付款后未到账",
    relatedOrderId: "bad id with spaces",
    idempotencyKey: KEY,
  })).rejects.toBeInstanceOf(PortalSupportClientError);
  expect(fetchFn).not.toHaveBeenCalled();
});

test("cognito BFF forwards relatedOrderId/kind in the write body", async () => {
  const fetchFn = vi.fn(async () => jsonResponse(404, { error: "not_found" }));
  const cognitoWriteFetch = vi.fn(async () =>
    jsonResponse(201, { request: ticketBody({ relatedOrderId: "pay-rel-1", relatedOrderKind: "recharge" }) }));
  const client = createHttpUserPortalClient({
    fetchFn: fetchFn as never,
    cognitoLoginEnabled: true,
    cognitoStoredEmail: () => "a@example.com",
    cognitoRefresh: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
    cognitoReadFetch: vi.fn(async () => jsonResponse(404, {})) as never,
    cognitoWriteFetch: cognitoWriteFetch as never,
  });
  const created = await client.support.create({
    sessionRef: SESSION, category: "subscription",
    message: "充值订单没有到账", clientTarget: "clash",
    title: "充值订单未到账",
    relatedOrderId: "pay-rel-1", relatedOrderKind: "recharge",
    idempotencyKey: KEY,
  });
  expect(created.request.relatedOrderId).toBe("pay-rel-1");
  expect(cognitoWriteFetch).toHaveBeenCalledWith(
    "/api/write/v1/me/support-requests", "tok", KEY,
    expect.objectContaining({ relatedOrderId: "pay-rel-1", relatedOrderKind: "recharge" }),
  );
});
