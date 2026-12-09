// Portal Cognito authentication client (identity sync-cut, Draft).
//
// Target chain (see identity-prep-frontend-2026-12-08.md):
//   1. bootstrap client USER_PASSWORD_AUTH first login (hash-imported
//      users only, first time); bootstrap tokens are discarded.
//   2. main client SRP login in the same interaction.
//   3. access token (5 min) held in memory only; refresh token kept in
//      sessionStorage for renewal; logout revokes + clears.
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

export function readStoredPortalCognitoEmail(): string | null {
  try {
    return sessionStorage.getItem(EMAIL_STORAGE_KEY);
  } catch {
    return null;
  }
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
          sessionStorage.setItem(REFRESH_STORAGE_KEY, refresh);
          sessionStorage.setItem(EMAIL_STORAGE_KEY, email);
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
  } catch (error) {
    if (error instanceof PortalCognitoChallengeError) throw error;
    // Fall through to SRP; SRP result is authoritative.
  }
  return srpLogin(email, password);
}

/** Renew the access token from the stored refresh token. */
export function refreshPortalSession(
  email: string,
  config = PORTAL_COGNITO_CONFIG,
): Promise<PortalCognitoSession> {
  const stored = sessionStorage.getItem(REFRESH_STORAGE_KEY);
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
  try {
    sessionStorage.removeItem(REFRESH_STORAGE_KEY);
    sessionStorage.removeItem(EMAIL_STORAGE_KEY);
  } catch {
    // ignore
  }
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
  "afterOccurredAt",
  "afterEntryRef",
  "afterCreatedAt",
  "afterOrderRef",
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
  if (limit === null || !/^[1-9]\d{0,2}$/.test(limit) || Number(limit) > 100) {
    return false;
  }
  for (const key of keys) {
    const value = params.get(key) ?? "";
    if (key === "afterOccurredAt" || key === "afterCreatedAt") {
      if (Number.isNaN(Date.parse(value))
        || new Date(value).toISOString() !== value) return false;
    } else if (key !== "limit"
      && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)) {
      return false;
    }
  }
  return true;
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
  return fetchImpl(path, {
    method: "GET",
    credentials: "omit",
    cache: "no-store",
    headers: { authorization: `Bearer ${accessToken}` },
  });
}

/** Same-origin BFF money-write proxy call (money batch). Bearer
 *  Cognito token + Idempotency-Key only, no ingress key, credentials
 *  omitted: flag-on writes go to the Worker via BFF/relay and never
 *  fall back to a BWH session (no dual write). Only the four user
 *  money writes are allowed; anything else throws before network. */
export const PORTAL_WRITE_PATHS = [
  "/api/write/v1/me/checkout/quote",
  "/api/write/v1/me/checkout/confirm",
  "/api/write/v1/me/checkout/cancel",
  "/api/write/v1/me/recharge/orders",
  "/api/write/v1/me/referral/link",
] as const;

export async function portalWriteFetch(
  path: string,
  accessToken: string,
  idempotencyKey: string,
  body: Record<string, string>,
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  if (!(PORTAL_WRITE_PATHS as readonly string[]).includes(path)) {
    throw new Error("write_path_not_allowed");
  }
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    throw new Error("write_idempotency_key_invalid");
  }
  return fetchImpl(path, {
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
