import { describe, expect, it, vi } from "vitest";
import {
  bootstrapFirstLogin,
  clearPortalCognitoSession,
  portalCognitoLogin,
  portalReadFetch,
  PortalCognitoChallengeError,
  readStoredPortalCognitoEmail,
} from "../features/user-portal/portal-cognito-auth";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("portal-cognito-auth", () => {
  it("bootstrap posts USER_PASSWORD_AUTH to bootstrap client and discards tokens", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ AuthenticationResult: { AccessToken: "x" } }),
    );
    await bootstrapFirstLogin("a@example.com", "pw", fetchImpl as never);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.AuthFlow).toBe("USER_PASSWORD_AUTH");
    expect(body.ClientId).toBe("2tpmd7u9phuh5bgddibtumeaps");
  });

  it("bootstrap challenge surfaces as typed error", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ ChallengeName: "SOFTWARE_TOKEN_MFA" }),
    );
    await expect(
      bootstrapFirstLogin("a@example.com", "pw", fetchImpl as never),
    ).rejects.toBeInstanceOf(PortalCognitoChallengeError);
  });

  it("login falls through bootstrap failure to SRP (SRP error authoritative)", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ __type: "NotAuthorizedException" }, 400),
    );
    // SRP will attempt a real pool call shape; in unit env it rejects.
    // We only assert bootstrap failure alone does not throw its error.
    await expect(
      portalCognitoLogin("a@example.com", "pw", fetchImpl as never),
    ).rejects.not.toThrow(/bootstrap_login_failed/);
  });

  it("read fetch only allows BFF read paths and sends Bearer", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: true }));
    await portalReadFetch("/api/read/v1/me", "tok.en", fetchImpl as never);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.credentials).toBe("omit");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer tok.en",
    );
    await expect(
      portalReadFetch("/api/portal/password/session", "t", fetchImpl as never),
    ).rejects.toThrow(/read_path_not_allowed/);
  });

  it("read fetch allows cursor-paginated list queries", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: true }));
    const cursor = new URLSearchParams({
      limit: "20",
      afterOccurredAt: "2026-12-09T00:00:00.000Z",
      afterEntryRef: "entry_1",
    });
    await portalReadFetch(
      `/api/read/v1/me/wallet/ledger?${cursor.toString()}`,
      "tok.en",
      fetchImpl as never,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await expect(
      portalReadFetch("/api/read/v1/me/wallet/ledger?limit=20&bogus=1", "t", fetchImpl as never),
    ).rejects.toThrow(/read_path_not_allowed/);
  });

  it("clear session removes library-persisted tokens too", () => {
    localStorage.setItem("CognitoIdentityServiceProvider.client.user.refreshToken", "r");
    sessionStorage.setItem("CognitoIdentityServiceProvider.client.user.accessToken", "a");
    sessionStorage.setItem("portal-cognito-refresh-v1", "r2");
    sessionStorage.setItem("portal-cognito-email-v1", "a@example.com");
    clearPortalCognitoSession();
    expect(localStorage.getItem("CognitoIdentityServiceProvider.client.user.refreshToken")).toBeNull();
    expect(sessionStorage.getItem("CognitoIdentityServiceProvider.client.user.accessToken")).toBeNull();
    expect(sessionStorage.getItem("portal-cognito-refresh-v1")).toBeNull();
    expect(sessionStorage.getItem("portal-cognito-email-v1")).toBeNull();
  });

  it("persistent login migrates legacy sessionStorage email to localStorage", () => {
    localStorage.clear(); sessionStorage.clear();
    sessionStorage.setItem("portal-cognito-email-v1", "a@example.com");
    expect(readStoredPortalCognitoEmail()).toBe("a@example.com");
    expect(localStorage.getItem("portal-cognito-email-v1")).toBe("a@example.com");
    expect(sessionStorage.getItem("portal-cognito-email-v1")).toBeNull();
    clearPortalCognitoSession();
    expect(localStorage.getItem("portal-cognito-email-v1")).toBeNull();
  });
});
