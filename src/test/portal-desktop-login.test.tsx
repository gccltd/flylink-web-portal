import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  buildDesktopLoopbackUrl,
  captureDesktopLoginRequest,
  clearCapturedDesktopLoginRequest,
  parseDesktopLoginHash,
} from "../features/user-portal/desktop-login";
import { DesktopLoginConfirmPage } from "../features/user-portal/desktop-login-confirm";
import { createHttpUserPortalClient } from "../features/user-portal/user-portal-http";

const STATE = "A".repeat(43);
const CHALLENGE = "b".repeat(43);
const VALID_HASH =
  `#portal=desktop-login&state=${STATE}&challenge=${CHALLENGE}&port=53123`;

afterEach(() => {
  cleanup();
  clearCapturedDesktopLoginRequest();
  window.history.replaceState(null, "", "/");
});

describe("desktop-login parameter parsing", () => {
  test("accepts the exact desktop-minted shape", () => {
    expect(parseDesktopLoginHash(VALID_HASH)).toEqual({
      kind: "valid",
      request: { state: STATE, codeChallenge: CHALLENGE, redirectPort: 53123 },
    });
    expect(parseDesktopLoginHash("#portal=dashboard")).toEqual({ kind: "none" });
    expect(parseDesktopLoginHash("")).toEqual({ kind: "none" });
  });

  test("rejects malformed state/challenge/port and extra or duplicate keys", () => {
    const invalid = [
      `#portal=desktop-login&state=short&challenge=${CHALLENGE}&port=53123`,
      `#portal=desktop-login&state=${STATE}&challenge=${"!".repeat(43)}&port=53123`,
      `#portal=desktop-login&state=${STATE}&challenge=${CHALLENGE}&port=80`,
      `#portal=desktop-login&state=${STATE}&challenge=${CHALLENGE}&port=1023`,
      `#portal=desktop-login&state=${STATE}&challenge=${CHALLENGE}&port=65536`,
      `#portal=desktop-login&state=${STATE}&challenge=${CHALLENGE}&port=053123`,
      `#portal=desktop-login&state=${STATE}&challenge=${CHALLENGE}&port=53123&extra=1`,
      `#portal=desktop-login&state=${STATE}&state=${STATE}&challenge=${CHALLENGE}&port=53123`,
      `#portal=desktop-login&state=${STATE}&port=53123`,
    ];
    for (const hash of invalid) {
      expect(parseDesktopLoginHash(hash), hash).toEqual({ kind: "invalid" });
    }
    // Boundary ports are valid.
    for (const port of [1024, 65535]) {
      expect(parseDesktopLoginHash(
        `#portal=desktop-login&state=${STATE}&challenge=${CHALLENGE}&port=${port}`,
      ).kind).toBe("valid");
    }
  });

  test("capture strips the parameters from the address bar and retains them", () => {
    window.history.replaceState(null, "", `/web/${VALID_HASH}`);
    const captured = captureDesktopLoginRequest();
    expect(captured.kind).toBe("valid");
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/web/");
    // Retained across the login round-trip (second capture, hash gone).
    expect(captureDesktopLoginRequest()).toEqual(captured);
    clearCapturedDesktopLoginRequest();
    expect(captureDesktopLoginRequest()).toEqual({ kind: "none" });
  });

  test("invalid parameters are also stripped and never retained as valid", () => {
    window.history.replaceState(null, "", "/web/#portal=desktop-login&state=x");
    expect(captureDesktopLoginRequest()).toEqual({ kind: "invalid" });
    expect(window.location.hash).toBe("");
  });
});

describe("desktop loopback handoff URL", () => {
  test("builds the 127.0.0.1 callback with code and state only", () => {
    const url = buildDesktopLoopbackUrl(
      { state: STATE, codeChallenge: CHALLENGE, redirectPort: 53123 },
      "C".repeat(43),
    );
    expect(url).toBe(
      `http://127.0.0.1:53123/callback?code=${"C".repeat(43)}&state=${STATE}`,
    );
  });

  test("refuses out-of-range ports and malformed codes", () => {
    for (const redirectPort of [80, 1023, 65536, 53123.5]) {
      expect(() => buildDesktopLoopbackUrl(
        { state: STATE, codeChallenge: CHALLENGE, redirectPort },
        "C".repeat(43),
      )).toThrow("desktop_login_handoff_invalid");
    }
    expect(() => buildDesktopLoopbackUrl(
      { state: STATE, codeChallenge: CHALLENGE, redirectPort: 53123 },
      "bad code!",
    )).toThrow("desktop_login_handoff_invalid");
  });
});

describe("desktop-login consent page", () => {
  function renderPage(overrides: Partial<Parameters<typeof DesktopLoginConfirmPage>[0]> = {}) {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <DesktopLoginConfirmPage
        locale="zh"
        onLocaleChange={() => {}}
        theme="light"
        onThemeChange={() => {}}
        email="a@example.com"
        invalid={false}
        pending={false}
        error=""
        onConfirm={onConfirm}
        onCancel={onCancel}
        {...overrides}
      />,
    );
    return { onConfirm, onCancel };
  }

  test("shows the account and warning; backend confirm only on explicit click", () => {
    const { onConfirm, onCancel } = renderPage();
    expect(screen.getByText(/a@example\.com/)).toBeInTheDocument();
    expect(screen.getByText(/仅当你刚刚在自己的桌面客户端点击了/)).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /取消/ }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /确认登录桌面客户端/ }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  test("invalid request offers no confirm action", () => {
    const { onConfirm } = renderPage({ invalid: true, email: "" });
    expect(screen.getByText(/没有向服务器发送任何请求/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /确认登录桌面客户端/ })).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe("desktop-login confirm client wiring", () => {
  const humanVerification = {
    challengeId: "synthetic", challengeAnswer: "synthetic", honeypot: "",
  } as never;

  async function loggedInClient(writeResponse: () => Response) {
    const cognitoWriteFetch = vi.fn(async () => writeResponse());
    const client = createHttpUserPortalClient({
      fetchFn: (async () => { throw new Error("bwh_must_not_be_called"); }) as never,
      cognitoLoginEnabled: true,
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch: async () => new Response(
        JSON.stringify({ account: { id: "acct-synth-1", status: "active" } }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
      cognitoWriteFetch,
    });
    await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw", humanVerification,
    });
    return { client, cognitoWriteFetch };
  }

  test("posts the exact confirm body with Bearer token and idempotency key", async () => {
    const { client, cognitoWriteFetch } = await loggedInClient(() => new Response(
      JSON.stringify({ code: "C".repeat(43), expiresAtMs: 1_900_000_300_000 }),
      { status: 200, headers: { "content-type": "application/json" } },
    ));
    const result = await client.desktopLogin!.confirm({
      state: STATE,
      codeChallenge: CHALLENGE,
      redirectPort: 53123,
      email: "a@example.com",
      idempotencyKey: "desktop-login-test-key-0001",
    });
    expect(result).toEqual({ code: "C".repeat(43), expiresAtMs: 1_900_000_300_000 });
    expect(cognitoWriteFetch).toHaveBeenCalledWith(
      "/api/write/v1/desktop-login/confirm",
      "tok",
      "desktop-login-test-key-0001",
      {
        state: STATE,
        codeChallenge: CHALLENGE,
        redirectPort: 53123,
        email: "a@example.com",
      },
    );
  });

  test("flag-off backend (503) and malformed success both fail closed", async () => {
    const unavailable = await loggedInClient(() => new Response(
      JSON.stringify({ error: { code: "desktop_login_unavailable" } }),
      { status: 503, headers: { "content-type": "application/json" } },
    ));
    await expect(unavailable.client.desktopLogin!.confirm({
      state: STATE, codeChallenge: CHALLENGE, redirectPort: 53123,
      email: "a@example.com",
    })).rejects.toThrow(/重新发起/);

    const malformed = await loggedInClient(() => new Response(
      JSON.stringify({ code: "bad code!" }),
      { status: 200, headers: { "content-type": "application/json" } },
    ));
    await expect(malformed.client.desktopLogin!.confirm({
      state: STATE, codeChallenge: CHALLENGE, redirectPort: 53123,
      email: "a@example.com",
    })).rejects.toThrow(/重新发起/);
  });

  test("non-Cognito surface never calls the write proxy", async () => {
    const cognitoWriteFetch = vi.fn(async () => new Response("{}"));
    const client = createHttpUserPortalClient({
      cognitoLoginEnabled: false,
      cognitoWriteFetch,
    });
    await expect(client.desktopLogin!.confirm({
      state: STATE, codeChallenge: CHALLENGE, redirectPort: 53123,
      email: "a@example.com",
    })).rejects.toThrow(/暂不可用/);
    expect(cognitoWriteFetch).not.toHaveBeenCalled();
  });
});
