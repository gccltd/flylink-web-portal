// Portal Cognito authentication client (identity sync-cut, Draft).
//
// Target chain (see identity-prep-frontend-2026-12-08.md):
//   1. bootstrap client USER_PASSWORD_AUTH first login (hash-imported
//      users only, first time); bootstrap tokens are discarded.
//   2. main client SRP login in the same interaction.
//   3. access token (5 min) held in memory only; refresh token kept in
//      localStorage for renewal (persistent login); logout revokes + clears.
//   4. business reads go same-origin to the BFF read proxy
//      (/api/read/v1/*) with the access token as Bearer; the browser
//      never holds the relay ingress key or Access credentials.
//
// Wiring (identity sync-cut): the login page reaches this module only
// when VITE_PORTAL_COGNITO_LOGIN_ENABLED=true at build time. Default
// off keeps BWH password-session login exactly as before; flipping the
// flag is part of the identity switch, together with registration
// closure (option A) and the BFF ingress key on the server.
import {
  AuthenticationDetails,
  CognitoRefreshToken,
  CognitoUser,
  CognitoUserPool,
} from "amazon-cognito-identity-js";

export const PORTAL_COGNITO_CONFIG = Object.freeze({
  region: "ap-northeast-1",
  userPoolId: "ap-northeast-1_k52Oj4Qhc",
  mainClientId: "bdajqt4ifjkb5cfmlsn9emtv4",
  bootstrapClientId: "2tpmd7u9phuh5bgddibtumeaps",
});

export function isPortalCognitoLoginEnabled(
  env: { VITE_PORTAL_COGNITO_LOGIN_ENABLED?: unknown } = import.meta.env as { VITE_PORTAL_COGNITO_LOGIN_ENABLED?: unknown },
): boolean {
  return env.VITE_PORTAL_COGNITO_LOGIN_ENABLED === "true"
    || env.VITE_PORTAL_COGNITO_LOGIN_ENABLED === true;
}

const REFRESH_STORAGE_KEY = "portal-cognito-refresh-v1";
const EMAIL_STORAGE_KEY = "portal-cognito-email-v1";

// Persistent login: refresh token + email live in localStorage so a
// refresh / browser restart keeps the session (refresh validity 30d);
// sessionStorage values from older builds are migrated on read.
// Logout clears both storages.
function readPersistent(key: string): string | null {
  try {
    const value = localStorage.getItem(key);
    if (value) return value;
  } catch { /* fall through */ }
  try {
    const legacy = sessionStorage.getItem(key);
    if (legacy) {
      try { localStorage.setItem(key, legacy); sessionStorage.removeItem(key); } catch { /* keep legacy */ }
      return legacy;
    }
  } catch { /* ignore */ }
  return null;
}
function writePersistent(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* memory only */ }
  try { sessionStorage.removeItem(key); } catch { /* ignore */ }
}
function removePersistent(key: string): void {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
  try { sessionStorage.removeItem(key); } catch { /* ignore */ }
}

export function readStoredPortalCognitoEmail(): string | null {
  return readPersistent(EMAIL_STORAGE_KEY);
}

export class PortalCognitoChallengeError extends Error {
  readonly challengeName: string;
  constructor(challengeName: string) {
    super(`cognito_challenge:${challengeName}`);
    this.challengeName = challengeName;
  }
}

export interface PortalCognitoSession {
  accessToken: string;
  expiresAtMs: number;
}

type FetchLike = typeof fetch;

function cognitoEndpoint(region: string): string {
  return `https://cognito-idp.${region}.amazonaws.com/`;
}

/** Bootstrap first login; returns nothing usable by design. */
export async function bootstrapFirstLogin(
  email: string,
  password: string,
  fetchImpl: FetchLike = fetch,
  config = PORTAL_COGNITO_CONFIG,
): Promise<void> {
  const response = await fetchImpl(cognitoEndpoint(config.region), {
    method: "POST",
    headers: {
      "content-type": "application/x-amz-json-1.1",
      "x-amz-target": "AWSCognitoIdentityProviderService.InitiateAuth",
    },
    body: JSON.stringify({
      AuthFlow: "USER_PASSWORD_AUTH",
      ClientId: config.bootstrapClientId,
      AuthParameters: { USERNAME: email, PASSWORD: password },
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ChallengeName?: string;
    __type?: string;
  };
  if (!response.ok) {
    throw new Error(`bootstrap_login_failed:${payload.__type ?? response.status}`);
  }
  if (payload.ChallengeName) {
    throw new PortalCognitoChallengeError(payload.ChallengeName);
  }
  // AuthenticationResult intentionally discarded: the bootstrap client
  // is not in the Worker allowlist; SRP on the main client follows.
}

let pendingTotpChallenge: { user: CognitoUser; email: string } | null = null;

/** Answer a pending SOFTWARE_TOKEN_MFA challenge from srpLogin. */
export function completePortalCognitoTotpChallenge(
  code: string,
): Promise<PortalCognitoSession> {
  const pending = pendingTotpChallenge;
  if (!pending) return Promise.reject(new Error("no_pending_mfa_challenge"));
  return new Promise((resolve, reject) => {
    pending.user.sendMFACode(code, {
      onSuccess(session) {
        pendingTotpChallenge = null;
        try {
          writePersistent(REFRESH_STORAGE_KEY, session.getRefreshToken().getToken());
          writePersistent(EMAIL_STORAGE_KEY, pending.email);
        } catch { /* memory only */ }
        resolve({
          accessToken: session.getAccessToken().getJwtToken(),
          expiresAtMs: session.getAccessToken().getExpiration() * 1000,
        });
      },
      onFailure(error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    }, "SOFTWARE_TOKEN_MFA");
  });
}

async function cognitoApi(
  target: string,
  body: Record<string, unknown>,
  fetchImpl: FetchLike,
  config = PORTAL_COGNITO_CONFIG,
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(cognitoEndpoint(config.region), {
    method: "POST",
    headers: {
      "content-type": "application/x-amz-json-1.1",
      "x-amz-target": `AWSCognitoIdentityProviderService.${target}`,
    },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    // Keep Cognito's message detail after the exception type: some
    // distinctions (e.g. password-history reuse vs. password rule,
    // both InvalidPasswordException) exist only in that message.
    // Presentation layers map it to localized copy; it is never
    // shown raw (portal-auth-errors guards cognito_ tokens).
    const detail = typeof payload.message === "string" ? payload.message.trim() : "";
    throw new Error(
      `cognito_${target}_failed:${String(payload.__type ?? response.status)}${detail ? `:${detail}` : ""}`,
    );
  }
  return payload;
}

/** Self-service sign-up (ported from core admin portal); Cognito emails the code. */
export async function portalCognitoSignUp(
  email: string, password: string,
  fetchImpl: FetchLike = fetch, config = PORTAL_COGNITO_CONFIG,
): Promise<void> {
  await cognitoApi("SignUp", {
    ClientId: config.mainClientId, Username: email, Password: password,
    UserAttributes: [{ Name: "email", Value: email }],
  }, fetchImpl, config);
}

export async function portalCognitoConfirmSignUp(
  email: string, code: string,
  fetchImpl: FetchLike = fetch, config = PORTAL_COGNITO_CONFIG,
): Promise<void> {
  await cognitoApi("ConfirmSignUp", {
    ClientId: config.mainClientId, Username: email, ConfirmationCode: code,
  }, fetchImpl, config);
}

/** Forgot password: Cognito emails a reset code to the account address. */
export async function portalCognitoForgotPassword(
  email: string,
  fetchImpl: FetchLike = fetch, config = PORTAL_COGNITO_CONFIG,
): Promise<void> {
  await cognitoApi("ForgotPassword", {
    ClientId: config.mainClientId, Username: email,
  }, fetchImpl, config);
}

/** Confirm a forgot-password reset with the emailed code + new password. */
export async function portalCognitoConfirmForgotPassword(
  email: string, code: string, newPassword: string,
  fetchImpl: FetchLike = fetch, config = PORTAL_COGNITO_CONFIG,
): Promise<void> {
  await cognitoApi("ConfirmForgotPassword", {
    ClientId: config.mainClientId, Username: email,
    ConfirmationCode: code, Password: newPassword,
  }, fetchImpl, config);
}

/** Change password for the signed-in user (access-token authorized). */
export async function portalCognitoChangePassword(
  accessToken: string, previousPassword: string, proposedPassword: string,
  fetchImpl: FetchLike = fetch, config = PORTAL_COGNITO_CONFIG,
): Promise<void> {
  await cognitoApi("ChangePassword", {
    AccessToken: accessToken,
    PreviousPassword: previousPassword,
    ProposedPassword: proposedPassword,
  }, fetchImpl, config);
}

export async function portalCognitoResendCode(
  email: string,
  fetchImpl: FetchLike = fetch, config = PORTAL_COGNITO_CONFIG,
): Promise<void> {
  await cognitoApi("ResendConfirmationCode", {
    ClientId: config.mainClientId, Username: email,
  }, fetchImpl, config);
}

/** Cognito MFA (software token) enrollment: returns the TOTP secret once. */
export async function portalCognitoAssociateTotp(
  accessToken: string,
  fetchImpl: FetchLike = fetch, config = PORTAL_COGNITO_CONFIG,
): Promise<string> {
  const payload = await cognitoApi("AssociateSoftwareToken",
    { AccessToken: accessToken }, fetchImpl, config);
  const secret = payload.SecretCode;
  if (typeof secret !== "string" || !secret) throw new Error("cognito_totp_secret_missing");
  return secret;
}

export async function portalCognitoVerifyTotp(
  accessToken: string, code: string,
  fetchImpl: FetchLike = fetch, config = PORTAL_COGNITO_CONFIG,
): Promise<void> {
  const payload = await cognitoApi("VerifySoftwareToken",
    { AccessToken: accessToken, UserCode: code }, fetchImpl, config);
  if (payload.Status !== "SUCCESS") throw new Error("cognito_totp_verify_failed");
  await cognitoApi("SetUserMFAPreference", {
    AccessToken: accessToken,
    SoftwareTokenMfaSettings: { Enabled: true, PreferredMfa: true },
  }, fetchImpl, config);
}

export async function portalCognitoMfaEnabled(
  accessToken: string,
  fetchImpl: FetchLike = fetch, config = PORTAL_COGNITO_CONFIG,
): Promise<boolean> {
  const payload = await cognitoApi("GetUser",
    { AccessToken: accessToken }, fetchImpl, config);
  const settings = payload.UserMFASettingList;
  return Array.isArray(settings) && settings.includes("SOFTWARE_TOKEN_MFA");
}

function mainPool(config = PORTAL_COGNITO_CONFIG): CognitoUserPool {
  return new CognitoUserPool({
    UserPoolId: config.userPoolId,
    ClientId: config.mainClientId,
  });
}

/** SRP login on the main client. */
export function srpLogin(
  email: string,
  password: string,
  config = PORTAL_COGNITO_CONFIG,
): Promise<PortalCognitoSession> {
  const user = new CognitoUser({ Username: email, Pool: mainPool(config) });
  const details = new AuthenticationDetails({
    Username: email,
    Password: password,
  });
  return new Promise((resolve, reject) => {
    user.authenticateUser(details, {
      onSuccess(session) {
        const refresh = session.getRefreshToken().getToken();
        try {
          writePersistent(REFRESH_STORAGE_KEY, refresh);
          writePersistent(EMAIL_STORAGE_KEY, email);
        } catch {
          // Storage unavailable: session lives in memory only.
        }
        resolve({
          accessToken: session.getAccessToken().getJwtToken(),
          expiresAtMs: session.getAccessToken().getExpiration() * 1000,
        });
      },
      onFailure(error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      },
      totpRequired() {
        // Retain the in-flight SRP user so completeSecondFactor can
        // answer the Cognito software-token MFA challenge (T1: Cognito
        // MFA is the only TOTP authority; no D1 secret).
        pendingTotpChallenge = { user, email };
        reject(new PortalCognitoChallengeError("SOFTWARE_TOKEN_MFA"));
      },
      newPasswordRequired() {
        reject(new PortalCognitoChallengeError("NEW_PASSWORD_REQUIRED"));
      },
      mfaRequired() {
        reject(new PortalCognitoChallengeError("SMS_MFA"));
      },
    });
  });
}

/**
 * Full login: bootstrap first-login attempt, then SRP. Bootstrap is
 * only needed once for hash-imported users; if it fails because the
 * user already completed first login, SRP still proceeds.
 */
export async function portalCognitoLogin(
  email: string,
  password: string,
  fetchImpl: FetchLike = fetch,
): Promise<PortalCognitoSession> {
  try {
    await bootstrapFirstLogin(email, password, fetchImpl);
  } catch {
    // Fall through to SRP (including a bootstrap MFA challenge: SRP
    // re-issues it on the main client where it can be answered);
    // SRP result is authoritative.
  }
  return srpLogin(email, password);
}

/** Renew the access token from the stored refresh token. */
export function refreshPortalSession(
  email: string,
  config = PORTAL_COGNITO_CONFIG,
): Promise<PortalCognitoSession> {
  const stored = readPersistent(REFRESH_STORAGE_KEY);
  if (!stored) return Promise.reject(new Error("no_refresh_token"));
  const user = new CognitoUser({ Username: email, Pool: mainPool(config) });
  return new Promise((resolve, reject) => {
    user.refreshSession(
      new CognitoRefreshToken({ RefreshToken: stored }),
      (error, session) => {
        if (error || !session) {
          reject(error instanceof Error ? error : new Error("refresh_failed"));
          return;
        }
        resolve({
          accessToken: session.getAccessToken().getJwtToken(),
          expiresAtMs: session.getAccessToken().getExpiration() * 1000,
        });
      },
    );
  });
}

export function clearPortalCognitoSession(): void {
  removePersistent(REFRESH_STORAGE_KEY);
  removePersistent(EMAIL_STORAGE_KEY);
  // amazon-cognito-identity-js persists its own session (incl. refresh
  // token) under CognitoIdentityServiceProvider.* in localStorage;
  // logout must clear those too or the refresh token survives logout.
  for (const storage of [localStorage, sessionStorage]) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key?.startsWith("CognitoIdentityServiceProvider.")) keys.push(key);
      }
      for (const key of keys) storage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

const READ_QUERY_PARAMS = new Set([
  "limit",
  "cursor",
  // Support Center list filters (status/category/q).
  "status",
  "category",
  "q",
  "afterOccurredAt",
  "afterEntryRef",
  "afterCreatedAt",
  "afterOrderRef",
  // Notification center reads (platform=web; appVersion reserved).
  "platform",
  "appVersion",
]);

function isAllowedReadPath(path: string): boolean {
  const [pathname, queryString, ...rest] = path.split("?");
  if (rest.length > 0) return false;
  if (!/^\/api\/read\/v1\/[a-z0-9/_\-.:]+$/i.test(pathname)) return false;
  if (queryString === undefined) return true;
  // Cursor-paginated list routes carry limit + a cursor pair; the old
  // limit-only pattern rejected those queries before any network call.
  const params = new URLSearchParams(queryString);
  const keys = [...params.keys()];
  if (keys.length === 0 || new Set(keys).size !== keys.length) return false;
  if (!keys.every((key) => READ_QUERY_PARAMS.has(key))) return false;
  const limit = params.get("limit");
  if (limit === null) {
    // Limit-less reads are only the notification unread-count shape
    // (platform, optionally appVersion); everything else keeps the
    // limit requirement.
    if (!keys.every((key) => key === "platform" || key === "appVersion")) return false;
  } else if (!/^[1-9]\d{0,2}$/.test(limit) || Number(limit) > 100) {
    return false;
  }
  for (const key of keys) {
    const value = params.get(key) ?? "";
    if (key === "afterOccurredAt" || key === "afterCreatedAt") {
      if (Number.isNaN(Date.parse(value))
        || new Date(value).toISOString() !== value) return false;
    } else if (key === "cursor") {
      // Support keyset cursors are base64url, up to 512 chars.
      if (!/^[A-Za-z0-9_-]{1,512}$/.test(value)) return false;
    } else if (key === "status") {
      if (!["OPEN", "IN_PROGRESS", "WAITING_USER", "RESOLVED", "CLOSED"].includes(value)) return false;
    } else if (key === "category") {
      if (!["subscription", "client_import", "account_security", "other"].includes(value)) return false;
    } else if (key === "platform") {
      if (!["web", "windows", "macos", "android", "ios"].includes(value)) return false;
    } else if (key === "appVersion") {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value)) return false;
    } else if (key === "q") {
      if (!value || value.trim() !== value || [...value].length > 100) return false;
    } else if (key !== "limit"
      && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)) {
      return false;
    }
  }
  return true;
}


// The desktop app is also served under portal.flinkvpn.com/web, but
// the root /api surface on that host belongs to the mobile portal
// project (its BFF forwards writes to the legacy upstream, which
// rejects Cognito tokens with 401). Prefix BFF calls with /web there
// so they reach this project's proxy (vercel.json rewrites).
export function portalBffPath(path: string): string {
  if (typeof window !== "undefined"
    && window.location.hostname === "portal.flinkvpn.com"
    && (window.location.pathname === "/web" || window.location.pathname.startsWith("/web/"))) {
    return `/web${path}`;
  }
  return path;
}

/** Same-origin BFF read proxy call; Bearer token only, no ingress key.
 *  Credentials are omitted on purpose: flag-on reads must not depend on
 *  (or be recognized by) any BWH cookie session -- no dual recognition. */
export async function portalReadFetch(
  path: string,
  accessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  if (!isAllowedReadPath(path)) {
    throw new Error("read_path_not_allowed");
  }
  return fetchImpl(portalBffPath(path), {
    method: "GET",
    credentials: "omit",
    cache: "no-store",
    headers: { authorization: `Bearer ${accessToken}` },
  });
}

/** Same-origin BFF money-write proxy call (money batch). Bearer
 *  Cognito token + Idempotency-Key only, no ingress key, credentials
 *  omitted: flag-on writes go to the Worker via BFF/relay and never
 *  fall back to a BWH session (no dual write). Only the enumerated
 *  user writes are allowed; anything else throws before network. */
export const PORTAL_WRITE_PATHS = [
  "/api/write/v1/me/checkout/quote",
  "/api/write/v1/me/checkout/confirm",
  "/api/write/v1/me/checkout/cancel",
  "/api/write/v1/me/recharge/orders",
  "/api/write/v1/me/referral/link",
  "/api/write/v1/me/subscription/generate",
  "/api/write/v1/me/subscription/reveal",
  "/api/write/v1/me/subscription/reset",
  "/api/write/v1/me/registration/provision",
  "/api/write/v1/me/giftcard/redeem",
  "/api/write/v1/me/giftcard/gift-email",
  "/api/write/v1/me/giftcard/purchase",
  "/api/write/v1/me/giftcard/preview",
  "/api/write/v1/me/support-requests",
  // Notification center mark-all-read (2026-12-28): empty body.
  "/api/write/v1/me/notifications/read-all",
  // Ads consent decision (2026-12-14): body is only {decision}; the
  // account is resolved server-side from the Cognito binding.
  "/api/write/v1/me/ads-consent",
  // Desktop web-login confirm (2026-12-22): body carries the PKCE
  // challenge/state/port/email; the one-time code comes back once.
  // Backend-gated by DESKTOP_WEB_LOGIN_ENABLED (default off).
  "/api/write/v1/desktop-login/confirm",
] as const;

// Dynamic write paths (one id segment), same allowlist discipline
// as PORTAL_WRITE_PATHS: support replies, gift reissue and the
// notification single mark-read only.
export const PORTAL_WRITE_PATH_PATTERNS = [
  /^\/api\/write\/v1\/me\/support-requests\/supt_[a-z0-9]+_[a-z0-9]{6}\/messages$/u,
  /^\/api\/write\/v1\/me\/giftcard\/my-gifts\/[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/reissue$/u,
  /^\/api\/write\/v1\/me\/notifications\/[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/read$/u,
] as const;

// My-gifts is a GET on the write surface (the purchase backend owns
// it there, not on the read surface): exact path only, Bearer only,
// no Idempotency-Key, credentials omitted like every BFF call.
export const PORTAL_GIFTCARD_MY_GIFTS_PATH = "/api/write/v1/me/giftcard/my-gifts";

export async function portalGiftcardMyGiftsFetch(
  path: string,
  accessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  if (path !== PORTAL_GIFTCARD_MY_GIFTS_PATH) {
    throw new Error("giftcard_my_gifts_path_not_allowed");
  }
  return fetchImpl(portalBffPath(path), {
    method: "GET",
    credentials: "omit",
    cache: "no-store",
    headers: { authorization: `Bearer ${accessToken}` },
  });
}

export async function portalWriteFetch(
  path: string,
  accessToken: string,
  idempotencyKey: string,
  body: Record<string, string | number>,
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  if (!(PORTAL_WRITE_PATHS as readonly string[]).includes(path)
      && !PORTAL_WRITE_PATH_PATTERNS.some((pattern) => pattern.test(path))) {
    throw new Error("write_path_not_allowed");
  }
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    throw new Error("write_idempotency_key_invalid");
  }
  return fetchImpl(portalBffPath(path), {
    method: "POST",
    credentials: "omit",
    cache: "no-store",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      "idempotency-key": idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

/** AI support assistant chat (2026-12-14). Same-origin BFF write
 *  surface, Bearer <redacted> only: no Idempotency-Key (chat is not a
 *  business write), no ingress key, credentials omitted. The exact
 *  path is the only allowlisted assistant entry; the response is an
 *  SSE stream the caller reads incrementally. The model is only ever
 *  called server-side (Worker); the browser never holds a model key. */
export const PORTAL_ASSISTANT_PATH = "/api/write/v1/me/support-assistant/respond";

export async function portalAssistantFetch(
  path: string,
  accessToken: string,
  body: { messages: Array<{ role: "user" | "assistant"; text: string }> },
  signal?: AbortSignal,
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  if (path !== PORTAL_ASSISTANT_PATH) {
    throw new Error("assistant_path_not_allowed");
  }
  return fetchImpl(portalBffPath(path), {
    method: "POST",
    credentials: "omit",
    cache: "no-store",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      accept: "text/event-stream",
    },
    body: JSON.stringify(body),
    signal,
  });
}
