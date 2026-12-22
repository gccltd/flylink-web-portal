// Desktop web-login handoff (contract 2026-12-22).
//
// The desktop client opens the portal with
//   #portal=desktop-login&state=<43 b64url>&challenge=<43 b64url>&port=<n>
// state is 32 random bytes and challenge is the PKCE S256 challenge
// (SHA-256 of the verifier the desktop keeps), so both are exactly 43
// base64url characters. The parameters are captured into memory and
// stripped from the address bar immediately, so they never linger in
// history; they survive the in-page login (including second factor)
// because they live in component state, not in the URL.
//
// Nothing here calls the backend: authorization happens only when the
// signed-in user clicks confirm on the consent page, which mints a
// one-time code that is handed back to the desktop loopback listener.

export type DesktopLoginRequest = {
  state: string;
  codeChallenge: string;
  redirectPort: number;
};

export type DesktopLoginCapture =
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "valid"; request: DesktopLoginRequest };

const B64URL_43 = /^[A-Za-z0-9_-]{43}$/u;
const ONE_TIME_CODE = /^[A-Za-z0-9_-]{16,128}$/u;

export function isValidDesktopRedirectPort(port: unknown): port is number {
  return typeof port === "number"
    && Number.isInteger(port)
    && port >= 1024
    && port <= 65535;
}

export function parseDesktopLoginHash(hash: string): DesktopLoginCapture {
  const query = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  if (query.get("portal") !== "desktop-login") return { kind: "none" };
  // Exact key set, each exactly once: anything else is not a request
  // the desktop client minted, and it must never reach the backend.
  const keys = [...query.keys()];
  if (keys.length !== 4
    || !["portal", "state", "challenge", "port"].every((key) => query.getAll(key).length === 1)) {
    return { kind: "invalid" };
  }
  const state = query.get("state") ?? "";
  const codeChallenge = query.get("challenge") ?? "";
  const portText = query.get("port") ?? "";
  if (!B64URL_43.test(state) || !B64URL_43.test(codeChallenge)
    || !/^[1-9][0-9]{3,4}$/u.test(portText)) {
    return { kind: "invalid" };
  }
  const redirectPort = Number(portText);
  if (!isValidDesktopRedirectPort(redirectPort)) return { kind: "invalid" };
  return { kind: "valid", request: { state, codeChallenge, redirectPort } };
}

// Memoized so a double-invoked state initializer (React StrictMode in
// dev) cannot lose the request after the first capture cleared the
// address bar. Cleared when the user cancels, dismisses an invalid
// request, or the handoff completes, so a later mount never
// resurrects a consumed request.
let capturedDesktopLogin: DesktopLoginCapture = { kind: "none" };

export function captureDesktopLoginRequest(
  win: Pick<Window, "location" | "history"> | undefined =
    typeof window === "undefined" ? undefined : window,
): DesktopLoginCapture {
  if (!win) return { kind: "none" };
  const parsed = parseDesktopLoginHash(win.location.hash);
  if (parsed.kind === "none") {
    return win.location.hash === "" ? capturedDesktopLogin : { kind: "none" };
  }
  capturedDesktopLogin = parsed;
  // Clear the parameters from the address bar right away (valid or
  // not): state/challenge must not sit in history or be copyable as a
  // reusable authorization link.
  win.history.replaceState(
    null, "", `${win.location.pathname}${win.location.search}`,
  );
  return capturedDesktopLogin;
}

export function clearCapturedDesktopLoginRequest(): void {
  capturedDesktopLogin = { kind: "none" };
}

/** Loopback callback the browser navigates to after confirm. The port
 *  is re-validated here so a tampered request object can never aim
 *  the one-time code at a privileged or out-of-range port; the host
 *  is fixed to 127.0.0.1 by construction. */
export function buildDesktopLoopbackUrl(
  request: DesktopLoginRequest,
  code: string,
): string {
  if (!isValidDesktopRedirectPort(request.redirectPort)
    || !B64URL_43.test(request.state)
    || !ONE_TIME_CODE.test(code)) {
    throw new Error("desktop_login_handoff_invalid");
  }
  const url = new URL(`http://127.0.0.1:${request.redirectPort}/callback`);
  url.searchParams.set("code", code);
  url.searchParams.set("state", request.state);
  return url.toString();
}
