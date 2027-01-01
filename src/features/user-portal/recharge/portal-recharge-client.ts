export type PortalRechargeOffer = {
  offerRef: string;
  quoteVersion: number;
  paidCoinUnits: number;
  amountMinor: number;
  currency: string;
  currencyExponent: number;
  paymentMethods: readonly PortalRechargePaymentMethod[];
  /*
   * Recharge bonus ladder (backend PR #1291): the Worker only emits
   * this key while RECHARGE_BONUS_ENABLED is on, so absence is the
   * normal off state and parses as 0. Present values are validated
   * as non-negative integers; the parser never invents a bonus the
   * server did not send.
   */
  bonusCoinUnits: number;
};

export type PortalRechargePaymentMethod = "alipay" | "wechat_pay" | "paypal";

export type PortalRechargeNextAction = {
  type: "redirect";
  url: string;
  expiresAt: string;
  /*
   * Aggregate cashier entry (2026-12-16): one scannable URL both
   * Alipay and WeChat can open; the aggregate page routes by UA and
   * offers manual channel buttons (异渠道兄弟单). Optional so orders
   * issued before the aggregate rollout keep parsing unchanged.
   */
  aggregateUrl?: string;
};

export type PortalRechargeOrderStatus =
  | "created"
  | "entry_ready"
  | "pending"
  | "payment_verified"
  | "credited"
  | "failed_no_charge"
  | "reconciliation_required"
  | "expired";

export type PortalRechargeOrder = {
  orderRef: string;
  offerRef: string;
  quoteVersion: number;
  expectedPaidCoinUnits: number;
  /*
   * Pinned at creation from the effective ladder (backend PR #1291).
   * Orders issued before the bonus rollout carry no such key; the
   * parser defaults them to 0 so historical orders keep reading.
   */
  expectedBonusCoinUnits: number;
  amountMinor: number;
  currency: string;
  currencyExponent: number;
  adapterKey: string;
  paymentMethod: PortalRechargePaymentMethod;
  status: PortalRechargeOrderStatus;
  providerOrderRef: string | null;
  nextAction: PortalRechargeNextAction | null;
  walletOperationRef: string | null;
  walletLotRef: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
};

export type PortalRechargeClient = {
  listOffers(input: { sessionRef: string }): Promise<PortalRechargeOffer[]>;
  createOrder(input: {
    sessionRef: string;
    offerRef: string;
    idempotencyKey: string;
    paymentMethod?: PortalRechargePaymentMethod;
    signal?: AbortSignal;
  }): Promise<PortalRechargeOrder>;
  listOrders(input: { sessionRef: string }): Promise<PortalRechargeOrder[]>;
  getOrder(input: {
    sessionRef: string;
    orderRef: string;
  }): Promise<PortalRechargeOrder>;
  captureOrder(input: {
    sessionRef: string;
    orderRef: string;
    idempotencyKey: string;
  }): Promise<PortalRechargeOrder>;
};

export type PortalRechargeClientErrorCode =
  | "payment_recharge_session_invalid"
  | "payment_recharge_order_not_found"
  | "payment_recharge_request_invalid"
  | "payment_recharge_unavailable"
  | "payment_recharge_order_not_created"
  | "payment_recharge_request_failed";

export class PortalRechargeClientError extends Error {
  readonly code: PortalRechargeClientErrorCode;
  readonly retryable: boolean;

  constructor(code: PortalRechargeClientErrorCode, retryable: boolean) {
    super("Portal recharge request failed.");
    this.name = "PortalRechargeClientError";
    this.code = code;
    this.retryable = retryable;
  }
}

const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const CURRENCY = /^[A-Z]{3}$/u;
const PAYMENT_METHODS = Object.freeze([
  "alipay", "wechat_pay", "paypal",
]) as readonly PortalRechargePaymentMethod[];
const STATUSES = new Set<PortalRechargeOrderStatus>([
  "created", "entry_ready", "pending", "payment_verified", "credited",
  "failed_no_charge", "reconciliation_required", "expired",
]);

function invalidProjection(): never {
  throw new PortalRechargeClientError("payment_recharge_request_failed", true);
}

function exactObject(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalidProjection();
  const keys = Reflect.ownKeys(value);
  if (
    keys.length !== fields.length
    || keys.some((key) => typeof key !== "string" || !fields.includes(key))
  ) return invalidProjection();
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    if (!descriptor?.enumerable || !("value" in descriptor)) return invalidProjection();
    result[field] = descriptor.value;
  }
  return result;
}

function exactArray(value: unknown): unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return invalidProjection();
  }
  return [...value];
}

function reference(value: unknown) {
  if (typeof value !== "string" || !REFERENCE.test(value)) return invalidProjection();
  return value;
}

function positiveInteger(value: unknown) {
  if (!Number.isSafeInteger(value) || (value as number) < 1) return invalidProjection();
  return value as number;
}

function nonNegativeInteger(value: unknown) {
  if (!Number.isSafeInteger(value) || (value as number) < 0) return invalidProjection();
  return value as number;
}

function currencyCode(value: unknown) {
  if (typeof value !== "string" || !CURRENCY.test(value)) return invalidProjection();
  return value;
}

function currencyExponent(value: unknown) {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 9) {
    return invalidProjection();
  }
  return value as number;
}

function paymentMethod(value: unknown): PortalRechargePaymentMethod {
  if (!PAYMENT_METHODS.includes(value as PortalRechargePaymentMethod)) return invalidProjection();
  return value as PortalRechargePaymentMethod;
}

function paymentMethods(value: unknown): readonly PortalRechargePaymentMethod[] {
  const values = exactArray(value).map(paymentMethod);
  if (
    values.length === 0
    || values.some((method, index) => values.indexOf(method) !== index)
    || values.some((method, index) => (
      PAYMENT_METHODS.indexOf(method) <= (index === 0 ? -1 : PAYMENT_METHODS.indexOf(values[index - 1]))
    ))
  ) return invalidProjection();
  return Object.freeze(values);
}

function nullableReference(value: unknown) {
  return value === null ? null : reference(value);
}

function timestamp(value: unknown) {
  if (
    typeof value !== "string"
    || Number.isNaN(Date.parse(value))
    || new Date(value).toISOString() !== value
  ) return invalidProjection();
  return value;
}

function offerProjection(value: unknown): PortalRechargeOffer {
  const baseFields = [
    "offerRef", "quoteVersion", "paidCoinUnits", "amountMinor", "currency", "currencyExponent",
  ];
  const keys = value && typeof value === "object" && !Array.isArray(value)
    ? Reflect.ownKeys(value)
    : [];
  // Optional keys ride the same version-branch pattern as V1/V2:
  // paymentMethods (V2) and bonusCoinUnits (bonus ladder, emitted
  // only while the backend switch is on) may each be present or
  // absent; any other key set still fails closed in exactObject.
  const hasPaymentMethods = keys.includes("paymentMethods");
  const hasBonus = keys.includes("bonusCoinUnits");
  const offer = exactObject(value, [
    ...baseFields,
    ...(hasPaymentMethods ? ["paymentMethods"] : []),
    ...(hasBonus ? ["bonusCoinUnits"] : []),
  ]);
  return {
    offerRef: reference(offer.offerRef),
    quoteVersion: positiveInteger(offer.quoteVersion),
    paidCoinUnits: positiveInteger(offer.paidCoinUnits),
    amountMinor: positiveInteger(offer.amountMinor),
    currency: currencyCode(offer.currency),
    currencyExponent: currencyExponent(offer.currencyExponent),
    paymentMethods: hasPaymentMethods
      ? paymentMethods(offer.paymentMethods)
      : Object.freeze([]),
    bonusCoinUnits: hasBonus ? nonNegativeInteger(offer.bonusCoinUnits) : 0,
  };
}

export type PortalRechargeTrustedActionOriginsByAdapter = Readonly<
  Record<string, readonly string[]>
>;

const DEFAULT_TRUSTED_ACTION_ORIGINS_BY_ADAPTER: PortalRechargeTrustedActionOriginsByAdapter =
  Object.freeze({
    paypal_v1: Object.freeze(["https://www.sandbox.paypal.com"]),
    // Production XSD entry URLs are issued only from this origin
    // (Worker xsd-create-client pins the same origin). Compiling it
    // in means a build that omits the optional origins JSON cannot
    // silently reject every real payment entry as untrusted.
    xsd_v1: Object.freeze(["https://www.xsd8866.com"]),
  });

function isUnsafeActionHost(hostname: string) {
  const normalized = hostname.toLowerCase();
  return normalized === "localhost"
    || normalized.endsWith(".localhost")
    || normalized.endsWith(".")
    || /^\d{1,3}(?:\.\d{1,3}){3}$/u.test(normalized)
    || (normalized.startsWith("[") && normalized.endsWith("]"));
}

function trustedActionOrigins(
  configured: PortalRechargeTrustedActionOriginsByAdapter | undefined,
) {
  // The compiled PayPal trust root cannot be overridden by build
  // config; other adapters (xsd_v1) may add reviewed origins on top
  // of their compiled defaults.
  if (configured && Object.hasOwn(configured, "paypal_v1")) {
    return invalidProjection();
  }
  const merged: Record<string, readonly string[]> = {
    ...DEFAULT_TRUSTED_ACTION_ORIGINS_BY_ADAPTER,
  };
  for (const [adapterKey, values] of Object.entries(configured ?? {})) {
    if (Array.isArray(values) && new Set(values).size !== values.length) {
      return invalidProjection();
    }
    merged[adapterKey] = [...new Set([
      ...(merged[adapterKey] ?? []),
      ...(Array.isArray(values) ? values : []),
    ])];
    // A non-array configured value must still fail closed below;
    // keep it visible to the validator instead of dropping it.
    if (!Array.isArray(values)) merged[adapterKey] = values;
  }
  const result = new Map<string, ReadonlySet<string>>();
  for (const [adapterKey, values] of Object.entries(merged)) {
    reference(adapterKey);
    if (!Array.isArray(values)) return invalidProjection();
    const origins = new Set<string>();
    for (const value of values) {
      if (typeof value !== "string" || /[^\x20-\x7e]/u.test(value)) {
        return invalidProjection();
      }
      let url: URL;
      try { url = new URL(value); } catch { return invalidProjection(); }
      if (
        url.protocol !== "https:"
        || url.origin !== value
        || url.username !== ""
        || url.password !== ""
        || isUnsafeActionHost(url.hostname)
      ) return invalidProjection();
      origins.add(url.origin);
    }
    if (origins.size !== values.length) return invalidProjection();
    result.set(adapterKey, origins);
  }
  return result;
}

export function parsePortalRechargeTrustedActionOriginsJson(
  raw: unknown,
): PortalRechargeTrustedActionOriginsByAdapter | undefined {
  if (raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
    return undefined;
  }
  if (typeof raw !== "string") return invalidProjection();
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return invalidProjection(); }
  if (
    !parsed
    || typeof parsed !== "object"
    || Array.isArray(parsed)
    || Object.getPrototypeOf(parsed) !== Object.prototype
  ) return invalidProjection();
  const configured = parsed as PortalRechargeTrustedActionOriginsByAdapter;
  trustedActionOrigins(configured);
  return configured;
}

// The aggregate cashier is served only from this origin/path
// (backend issues https://agent-control.flinkvpn.com/pay/recharge/
// :ref?t=HMAC). Compiled in like the XSD origin: a forged or
// look-alike aggregate URL must never reach the QR code, because
// both payment apps would happily scan it.
const AGGREGATE_ACTION_ORIGIN = "https://agent-control.flinkvpn.com";
const AGGREGATE_ACTION_PATH_PREFIX = "/pay/recharge/";

function aggregateUrlProjection(value: unknown): string {
  if (typeof value !== "string" || /[^\x20-\x7e]/u.test(value)) {
    return invalidProjection();
  }
  let url: URL;
  try { url = new URL(value); } catch { return invalidProjection(); }
  if (
    url.protocol !== "https:"
    || url.origin !== AGGREGATE_ACTION_ORIGIN
    || url.username !== ""
    || url.password !== ""
    || url.hash !== ""
    || !url.pathname.startsWith(AGGREGATE_ACTION_PATH_PREFIX)
    || url.pathname.length <= AGGREGATE_ACTION_PATH_PREFIX.length
  ) return invalidProjection();
  return value;
}

/*
 * WeChat native entry (2026-12-24): the backend may issue
 * weixin://wxpay/bizpayurl?pr=... as the next-action URL for a
 * wechat_pay order. It is a QR payload only — a desktop browser
 * must never navigate to it (see payment handoff) — so it is
 * accepted strictly for that one method and shape: wxpay host, a
 * real path, no credentials, port or fragment, bounded length, no
 * whitespace. Any other method or shape fails closed exactly like
 * an untrusted https origin.
 */
const WEIXIN_ACTION_MAX_LENGTH = 2048;

function isWeixinActionUrl(value: string) {
  // Non-ASCII/control characters are already rejected by the caller.
  if (value.length > WEIXIN_ACTION_MAX_LENGTH || /\s/u.test(value)) {
    return false;
  }
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  return url.protocol === "weixin:"
    && url.hostname === "wxpay"
    && url.username === ""
    && url.password === ""
    && url.port === ""
    && url.pathname.startsWith("/bizpayurl")
    && Boolean(url.searchParams.get("pr"));
}

function nextActionProjection(
  value: unknown,
  adapterKey: string,
  paymentMethodValue: PortalRechargePaymentMethod,
  trustedOrigins: ReadonlyMap<string, ReadonlySet<string>>,
): PortalRechargeOrder["nextAction"] {
  if (value === null) return null;
  const keys = value && typeof value === "object" && !Array.isArray(value)
    ? Reflect.ownKeys(value)
    : [];
  const hasAggregate = keys.includes("aggregateUrl");
  const action = exactObject(value, hasAggregate
    ? ["type", "url", "expiresAt", "aggregateUrl"]
    : ["type", "url", "expiresAt"]);
  if (
    action.type !== "redirect"
    || typeof action.url !== "string"
    || /[^\x20-\x7e]/u.test(action.url)
  ) return invalidProjection();
  if (paymentMethodValue === "wechat_pay" && isWeixinActionUrl(action.url)) {
    return {
      type: "redirect",
      url: action.url,
      expiresAt: timestamp(action.expiresAt),
      ...(hasAggregate
        ? { aggregateUrl: aggregateUrlProjection(action.aggregateUrl) }
        : {}),
    };
  }
  let url: URL;
  try { url = new URL(action.url); } catch { return invalidProjection(); }
  if (
    url.protocol !== "https:"
    || url.username !== ""
    || url.password !== ""
    || url.port !== ""
    || isUnsafeActionHost(url.hostname)
    || !((trustedOrigins.get(adapterKey)?.has(url.origin) && url.hash === "")
      || (adapterKey === "xsd_v1"
        && (url.hostname === "xsd8866.com"
          || url.hostname.endsWith(".xsd8866.com"))))
  ) return invalidProjection();
  return {
    type: "redirect",
    url: action.url,
    expiresAt: timestamp(action.expiresAt),
    ...(hasAggregate
      ? { aggregateUrl: aggregateUrlProjection(action.aggregateUrl) }
      : {}),
  };
}

function orderProjection(
  value: unknown,
  trustedOrigins: ReadonlyMap<string, ReadonlySet<string>>,
): PortalRechargeOrder {
  const keys = value && typeof value === "object" && !Array.isArray(value)
    ? Reflect.ownKeys(value)
    : [];
  // expectedBonusCoinUnits is additive (backend PR #1291): orders
  // issued before the rollout omit it and read as 0; any other key
  // set still fails closed in exactObject.
  const hasBonus = keys.includes("expectedBonusCoinUnits");
  const order = exactObject(value, [
    "orderRef", "offerRef", "quoteVersion", "expectedPaidCoinUnits",
    ...(hasBonus ? ["expectedBonusCoinUnits"] : []),
    "amountMinor",
    "currency", "currencyExponent", "adapterKey", "paymentMethod", "status",
    "providerOrderRef", "nextAction", "walletOperationRef", "walletLotRef",
    "expiresAt", "createdAt", "updatedAt",
  ]);
  if (!STATUSES.has(order.status as PortalRechargeOrderStatus)) return invalidProjection();
  const adapterKey = reference(order.adapterKey);
  const orderPaymentMethod = paymentMethod(order.paymentMethod);
  return {
    orderRef: reference(order.orderRef),
    offerRef: reference(order.offerRef),
    quoteVersion: positiveInteger(order.quoteVersion),
    expectedPaidCoinUnits: positiveInteger(order.expectedPaidCoinUnits),
    expectedBonusCoinUnits: hasBonus
      ? nonNegativeInteger(order.expectedBonusCoinUnits)
      : 0,
    amountMinor: positiveInteger(order.amountMinor),
    currency: currencyCode(order.currency),
    currencyExponent: currencyExponent(order.currencyExponent),
    adapterKey,
    paymentMethod: orderPaymentMethod,
    status: order.status as PortalRechargeOrderStatus,
    providerOrderRef: nullableReference(order.providerOrderRef),
    nextAction: nextActionProjection(
      order.nextAction, adapterKey, orderPaymentMethod, trustedOrigins,
    ),
    walletOperationRef: nullableReference(order.walletOperationRef),
    walletLotRef: nullableReference(order.walletLotRef),
    expiresAt: timestamp(order.expiresAt),
    createdAt: timestamp(order.createdAt),
    updatedAt: timestamp(order.updatedAt),
  };
}

function endpoint(baseUrl: string, path: string) {
  return `${baseUrl.replace(/\/+$/u, "")}${path}`;
}

// LOAD-P1-02: every GET recharge read (offers / orders / order status) is
// bounded to 15 s — the same bound the wallet/referral clients already
// have. POST writes are NOT bounded here: createOrder already carries a
// caller signal with a 30 s deadline at the hook level, and aborting a
// money mutation mid-flight needs a per-endpoint retry-safety audit first.
const RECHARGE_READ_TIMEOUT_MS = 15_000;

/*
 * Definite create rejection (2026-12-24): a 503 whose body code is
 * recharge_order_not_created means the server created no order and
 * no payment entry exists, so the caller may safely release the
 * create intent and retry (another channel included) instead of
 * wedging on create_unknown. The api proxy forwards the upstream
 * status and body verbatim, and the Worker jsonError shape is
 * { error: { code } }; the string and top-level variants are the
 * other shapes already read elsewhere in this codebase. Only the
 * exact code counts — any other 503 stays an unknown outcome.
 */
async function isOrderNotCreatedResponse(response: Response) {
  let body: unknown;
  try { body = await response.json(); } catch { return false; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const record = body as Record<string, unknown>;
  if (record.code === "recharge_order_not_created") return true;
  if (record.error === "recharge_order_not_created") return true;
  const error = record.error;
  return Boolean(
    error && typeof error === "object" && !Array.isArray(error)
    && (error as Record<string, unknown>).code === "recharge_order_not_created",
  );
}

async function request<T>(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  status: number | readonly number[],
  project: (value: unknown) => T,
) {
  let response: Response;
  const isRead = (init.method ?? "GET").toUpperCase() === "GET";
  const controller = new AbortController();
  const forwardAbort = () => controller.abort(init.signal?.reason);
  if (init.signal?.aborted) forwardAbort();
  else init.signal?.addEventListener("abort", forwardAbort, { once: true });
  const timeout = isRead
    ? setTimeout(() => controller.abort(), RECHARGE_READ_TIMEOUT_MS)
    : undefined;
  try {
    response = await fetchFn(url, { ...init, signal: controller.signal });
  } catch {
    throw new PortalRechargeClientError("payment_recharge_request_failed", true);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
    init.signal?.removeEventListener("abort", forwardAbort);
  }
  if (!(Array.isArray(status) ? status : [status]).includes(response.status)) {
    if (response.status === 401) {
      throw new PortalRechargeClientError("payment_recharge_session_invalid", false);
    }
    if (response.status === 404) {
      throw new PortalRechargeClientError("payment_recharge_unavailable", true);
    }
    if (response.status === 503 && await isOrderNotCreatedResponse(response)) {
      throw new PortalRechargeClientError("payment_recharge_order_not_created", true);
    }
    throw new PortalRechargeClientError(
      "payment_recharge_request_failed",
      response.status >= 500 || response.status === 429,
    );
  }
  let body: unknown;
  try { body = await response.json(); } catch { return invalidProjection(); }
  return project(body);
}

function headers(sessionRef: string, json = false): Record<string, string> {
  const result = { "X-Portal-Session": reference(sessionRef) };
  return json ? { ...result, "Content-Type": "application/json" } : result;
}

export function createPortalRechargeClient({
  baseUrl = "",
  fetchFn = fetch,
  trustedActionOriginsByAdapter,
}: {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  trustedActionOriginsByAdapter?: PortalRechargeTrustedActionOriginsByAdapter;
} = {}): PortalRechargeClient {
  const trustedOrigins = trustedActionOrigins(trustedActionOriginsByAdapter);
  return Object.freeze({
    listOffers({ sessionRef }) {
      return request(
        fetchFn,
        endpoint(baseUrl, "/api/portal/coins/recharge/offers"),
        {
          method: "GET",
          headers: {
            ...headers(sessionRef),
            "X-Portal-Recharge-Offers-Version": "2",
          },
        },
        200,
        (body) => exactArray(exactObject(body, ["offers"]).offers).map(offerProjection),
      );
    },
    createOrder({ sessionRef, offerRef, idempotencyKey, paymentMethod: selectedMethod, signal }) {
      return request(
        fetchFn,
        endpoint(baseUrl, "/api/portal/coins/recharge/orders"),
        {
          method: "POST",
          signal,
          headers: headers(sessionRef, true),
          body: JSON.stringify({
            offerRef: reference(offerRef),
            idempotencyKey: reference(idempotencyKey),
            ...(selectedMethod !== undefined
              ? { paymentMethod: paymentMethod(selectedMethod) }
              : {}),
          }),
        },
        // Create answers 201; an idempotent replay of a historical
        // order may answer 200. Both carry the same order projection;
        // rejecting 200 wedges recovery on the unresolved attempt.
        [200, 201],
        (body) => orderProjection(
          exactObject(exactObject(body, ["recharge"]).recharge, ["order"]).order,
          trustedOrigins,
        ),
      );
    },
    listOrders({ sessionRef }) {
      return request(
        fetchFn,
        endpoint(baseUrl, "/api/portal/coins/recharge/orders"),
        { method: "GET", headers: headers(sessionRef) },
        200,
        (body) => exactArray(exactObject(body, ["recharges"]).recharges)
          .map((order) => orderProjection(order, trustedOrigins)),
      );
    },
    getOrder({ sessionRef, orderRef }) {
      const expectedRef = reference(orderRef);
      return request(
        fetchFn,
        endpoint(baseUrl, `/api/portal/coins/recharge/orders/${encodeURIComponent(expectedRef)}`),
        { method: "GET", headers: headers(sessionRef) },
        200,
        (body) => {
          const order = orderProjection(
            exactObject(exactObject(body, ["recharge"]).recharge, ["order"]).order,
            trustedOrigins,
          );
          return order.orderRef === expectedRef ? order : invalidProjection();
        },
      );
    },
    captureOrder({ sessionRef, orderRef, idempotencyKey }) {
      const expectedRef = reference(orderRef);
      return request(
        fetchFn,
        endpoint(baseUrl, `/api/portal/coins/recharge/orders/${encodeURIComponent(expectedRef)}/capture`),
        {
          method: "POST",
          headers: headers(sessionRef, true),
          body: JSON.stringify({ idempotencyKey: reference(idempotencyKey) }),
        },
        200,
        (body) => {
          const order = orderProjection(
            exactObject(exactObject(body, ["recharge"]).recharge, ["order"]).order,
            trustedOrigins,
          );
          return order.orderRef === expectedRef ? order : invalidProjection();
        },
      );
    },
  });
}
