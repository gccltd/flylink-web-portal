import { describe, expect, it, vi } from "vitest";
import { createHttpUserPortalClient } from "../features/user-portal/user-portal-http";
import { isPortalCognitoLoginEnabled } from "../features/user-portal/portal-cognito-auth";
import type { PortalSession } from "../features/user-portal/user-portal-types";

const humanVerification = { challengeId: "synthetic", challengeAnswer: "synthetic", honeypot: "" } as never;

function meResponse(status = 200) {
  return new Response(
    JSON.stringify({ account: { id: "acct-synth-1", status: "active" } }),
    { status, headers: { "content-type": "application/json" } },
  );
}

describe("portal cognito wiring (flag gated)", () => {
  it("flag defaults off and only explicit true enables", () => {
    expect(isPortalCognitoLoginEnabled({})).toBe(false);
    expect(isPortalCognitoLoginEnabled({ VITE_PORTAL_COGNITO_LOGIN_ENABLED: "false" })).toBe(false);
    expect(isPortalCognitoLoginEnabled({ VITE_PORTAL_COGNITO_LOGIN_ENABLED: "true" })).toBe(true);
  });

  it("flag on: password login goes Cognito -> BFF /me, no BWH session call", async () => {
    const fetchFn = vi.fn(async () => { throw new Error("bwh_must_not_be_called"); });
    const cognitoLogin = vi.fn(async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }));
    const cognitoReadFetch = vi.fn(async () => meResponse());
    const client = createHttpUserPortalClient({
      fetchFn: fetchFn as never,
      cognitoLoginEnabled: true,
      cognitoLogin,
      cognitoReadFetch,
    });
    const session = await client.authenticate({
      mode: "password",
      accountId: "a@example.com",
      password: "pw",
      humanVerification,
    });
    expect(cognitoLogin).toHaveBeenCalledWith("a@example.com", "pw");
    expect(cognitoReadFetch).toHaveBeenCalledWith("/api/read/v1/me", "tok");
    expect(fetchFn).not.toHaveBeenCalled();
    expect(session).toMatchObject({ userRef: "acct-synth-1", displayName: "a@example.com" });
  });

  it("flag on: unbound /me fails closed", async () => {
    const client = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch: async () => meResponse(403),
    });
    await expect(client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw", humanVerification,
    })).rejects.toThrow();
  });

  it("flag on: restore uses refresh + /me; logout clears without BWH", async () => {
    const fetchFn = vi.fn(async () => { throw new Error("bwh_must_not_be_called"); });
    const cognitoClearSession = vi.fn();
    const client = createHttpUserPortalClient({
      fetchFn: fetchFn as never,
      cognitoLoginEnabled: true,
      cognitoStoredEmail: () => "a@example.com",
      cognitoRefresh: async () => ({ accessToken: "tok2", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch: async () => meResponse(),
      cognitoClearSession,
    });
    const restored = await client.restoreSession?.();
    expect(restored?.userRef).toBe("acct-synth-1");
    await client.logout?.({ sessionRef: "unused" });
    expect(cognitoClearSession).toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("flag off: password login still uses BWH session endpoint", async () => {
    const calls: string[] = [];
    const fetchFn = vi.fn(async (input: string) => {
      calls.push(String(input));
      return new Response(JSON.stringify({
        session: {
          sessionRef: `portalctx_${"a".repeat(64)}`,
          transport: "cookie",
          expiresAt: "2027-01-01T00:00:00.000Z",
          issuedAt: "2026-12-08T00:00:00.000Z",
          userRef: "acct-synth-1",
          displayName: "a@example.com",
          authMethod: "password",
          status: "active",
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const cognitoLogin = vi.fn(async () => { throw new Error("cognito_must_not_be_called"); });
    const client = createHttpUserPortalClient({
      fetchFn: fetchFn as never,
      cognitoLoginEnabled: false,
      cognitoLogin,
    });
    const session = await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw", humanVerification,
    });
    expect(cognitoLogin).not.toHaveBeenCalled();
    expect(calls.some((url) => url.includes("/api/portal/password/session"))).toBe(true);
    expect(session.userRef).toBe("acct-synth-1");
  });
});

describe("portal cognito business surface (flag on, no BWH)", () => {
  function flagOnClient(readBodies: Record<string, unknown>) {
    const fetchFn = vi.fn(async () => { throw new Error("bwh_must_not_be_called"); });
    const cognitoReadFetch = vi.fn(async (path: string) => {
      if (path === "/api/read/v1/me") return meResponse();
      const body = readBodies[path];
      return new Response(JSON.stringify(body ?? {}), {
        status: body === undefined ? 404 : 200,
        headers: { "content-type": "application/json" },
      });
    });
    const client = createHttpUserPortalClient({
      fetchFn: fetchFn as never,
      cognitoLoginEnabled: true,
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch,
      cognitoMfaEnabled: async () => false,
    });
    return { client, fetchFn, cognitoReadFetch };
  }
  async function login(client: ReturnType<typeof flagOnClient>["client"]): Promise<PortalSession> {
    const result = await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw", humanVerification,
    });
    if (result.status !== "authenticated_preview") {
      throw new Error(`expected authenticated session, got ${result.status}`);
    }
    return result;
  }

  it("reads go through BFF: entitlements, ads consent, wallet, referral", async () => {
    const { client, fetchFn, cognitoReadFetch } = flagOnClient({
      "/api/read/v1/me/entitlements": { entitlements: [{
        id: "ent-1", plan: "monthly_basic", status: "active",
        validFrom: "2026-12-01T00:00:00.000Z", validUntil: "2027-01-01T00:00:00.000Z",
        maxDevices: 3, trafficLimitBytes: 100 * 1024 ** 3,
        createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
      }] },
      "/api/read/v1/me/subscription/requests": { items: [] },
      "/api/read/v1/me/usage": { usage: [{
        entitlementId: "ent-1", uploadBytes: 1024, downloadBytes: 2048,
        totalBytes: 3072, lastObservedAt: "2026-12-09T12:54:32.000Z",
      }], quotas: [] },
      "/api/read/v1/me/ads-consent": { consent: null },
      "/api/read/v1/me/wallet": {
        wallet: { ref: "w-1", status: "active", version: 2, createdAt: "x", updatedAt: "y" },
        balances: [
          { coinType: "paid_coins", availableUnits: 10, heldUnits: 1 },
          { coinType: "bonus_coins", availableUnits: 5, heldUnits: 0 },
        ],
      },
      "/api/read/v1/me/referral/profile": { profile: {
        eligible: true, linkPath: `/r/${"A".repeat(32)}`,
        policy: { policyRef: "p1", version: 1, effectiveAt: "2026-01-01T00:00:00.000Z",
          rateBps: 1000, rounding: "floor", attributionDays: 30, confirmationDays: 7 },
        attributionDays: 30,
      } },
      "/api/read/v1/me/referral/performance": { performance: {
        registrations: 2, firstRechargeConversions: 1,
        creditedFirstRechargeCoins: 3, pendingRewardCoins: 0,
        availableRewardCoins: 3, reversedRewardCoins: 0,
        conversionRate: 0.5, reconciliationRequired: false,
      } },
    });
    const session = await login(client);
    expect(session.sessionRef).toBe("cognito_read_only");
    const state = await client.fetchCurrentState({ userRef: session.userRef, sessionRef: session.sessionRef });
    expect(state.accountEntitlements?.[0]).toMatchObject({ entitlementRef: "ent-1", usable: true });
    expect(state.accountEntitlements?.[0]?.usage).toEqual({
      uploadBytes: 1024, downloadBytes: 2048, usedBytes: 3072,
      updatedAt: "2026-12-09T12:54:32.000Z",
    });
    expect(state.subscriptionRequests).toEqual([]);
    const consent = await client.adsConsent!.getConsent({ sessionRef: session.sessionRef! });
    expect(consent.decision).toBe("unknown");
    const wallet = await client.wallet.getSummary({ sessionRef: session.sessionRef! });
    expect(wallet).toMatchObject({ status: "active", spendableUnits: 15, heldUnits: 1 });
    const profile = await client.referral.getProfile({ sessionRef: session.sessionRef! });
    expect(profile.linkPath).toBe(`/r/${"A".repeat(32)}`);
    expect(profile.attributionDays).toBe(30);
    expect(profile.policy?.policyRef).toBe("p1");
    const performance = await client.referral.getPerformance({ sessionRef: session.sessionRef! });
    expect(performance.registrations).toBe(2);
    const model = await client.commerceModel.getCommerceModel({ sessionRef: session.sessionRef! });
    expect(model).toBe("legacy");
    expect(fetchFn).not.toHaveBeenCalled();
    expect(cognitoReadFetch.mock.calls.map((call) => call[0])).toContain("/api/read/v1/me/wallet");
  });

  it("recharge offers and wallet ledger load through BFF projections", async () => {
    const { client, fetchFn, cognitoReadFetch } = flagOnClient({
      "/api/read/v1/recharge/offers": { offers: [{
        offerRef: "recharge-10", coinUnits: 10, currency: "CNY", amountMinor: 1000,
        provider: "xsd", quoteVersion: 1, paidCoinUnits: 10, currencyExponent: 2,
        paymentMethods: ["alipay"],
      }] },
      "/api/read/v1/me/recharge/orders": { recharges: [{
        orderRef: "pay-1", offerRef: "recharge-10", quoteVersion: 1,
        expectedPaidCoinUnits: 10, amountMinor: 1000, currency: "CNY",
        currencyExponent: 2, adapterKey: "xsd_v1", paymentMethod: "alipay",
        status: "credited", providerOrderRef: null, nextAction: null,
        walletOperationRef: null, walletLotRef: null,
        expiresAt: "2026-12-09T00:15:00.000Z",
        createdAt: "2026-12-09T00:00:00.000Z",
        updatedAt: "2026-12-09T00:00:00.000Z",
      }] },
      "/api/read/v1/me/wallet/ledger?limit=25": {
        entries: [{
          entryRef: "led-2", operation: "giftcard_purchase_debit",
          coinType: "paid_coins",
          amountUnits: 20, orderRef: null, sourceType: "giftcard_purchase",
          resultingWalletVersion: 3, resultingWalletStatus: "active",
          occurredAt: "2026-12-09T01:00:00.000Z",
        }, {
          entryRef: "led-1", operation: "credit", coinType: "paid_coins",
          amountUnits: 10, orderRef: "ord-1", sourceType: "recharge",
          resultingWalletVersion: 2, resultingWalletStatus: "active",
          occurredAt: "2026-12-09T00:00:00.000Z",
        }],
        nextCursor: null,
      },
    });
    const session = await login(client);
    const offers = await client.recharge.listOffers({ sessionRef: session.sessionRef! });
    expect(offers).toEqual([{
      offerRef: "recharge-10", quoteVersion: 1, paidCoinUnits: 10,
      amountMinor: 1000, currency: "CNY", currencyExponent: 2,
      paymentMethods: ["alipay"],
    }]);
    const orders = await client.recharge.listOrders({ sessionRef: session.sessionRef! });
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ orderRef: "pay-1", status: "credited" });
    const ledger = await client.wallet.listLedger({ sessionRef: session.sessionRef!, limit: 25 });
    // Giftcard purchase debit (2026-12-14 wallet retry): the Worker
    // passes the operation through; the adapt + strict parser must
    // accept it or the whole ledger page fails closed.
    expect(ledger.entries[0]).toMatchObject({
      entryRef: "led-2", category: "giftcard_purchase_debit",
      coinType: "paid_coins", amountUnits: 20,
      availableDeltaUnits: -20, pendingDeltaUnits: 0, heldDeltaUnits: 0,
      totalDeltaUnits: -20, relatedOrderRef: null,
    });
    expect(ledger.entries[1]).toMatchObject({
      entryRef: "led-1", category: "credit", coinType: "paid_coins",
      amountUnits: 10, totalDeltaUnits: 10, relatedOrderRef: "ord-1",
    });
    expect(ledger.nextCursor).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(cognitoReadFetch.mock.calls.map((call) => call[0])).toContain("/api/read/v1/recharge/offers");
  });

  it("writes and unmapped reads fail closed locally, no BWH call", async () => {
    const { client, fetchFn, cognitoReadFetch } = flagOnClient({});
    const session = await login(client);
    const ref = session.sessionRef!;
    await expect(client.createPaymentCheckout({
      userRef: session.userRef, sessionRef: ref, planId: "monthly_basic",
    } as never)).rejects.toThrow(/暂不可用/);
    await expect(client.fetchSecurityState!({ sessionRef: ref }))
      .resolves.toMatchObject({ authenticatorBound: false });
    await expect(client.fetchCurrentResource!({ sessionRef: ref })).rejects.toThrow(/暂不可用/);
    // Ads consent is a mapped BFF write now: it reaches the write
    // proxy (mocked fetch rejects), never a BWH consent path.
    await expect(client.adsConsent!.setConsent({ sessionRef: ref, adUserData: true }))
      .rejects.toThrow();
    await expect(client.submitSupportRequest({} as never)).rejects.toThrow(/support@gccwebos.com/);
    // Referral link is a mapped money write: it reaches the BFF write
    // proxy (mocked fetch rejects), never a BWH referral path.
    await expect(client.referral.createLink({ sessionRef: ref })).rejects.toThrow();
    await expect(client.commerce.createOrder({ sessionRef: ref } as never)).rejects.toThrow();
    expect((fetchFn.mock.calls as unknown[][]).map((call) => call[0]))
      .toEqual(["/api/write/v1/me/ads-consent", "/api/write/v1/me/referral/link"]);
    // Only the login /me read reached the BFF.
    expect(cognitoReadFetch.mock.calls.map((call) => call[0])).toEqual(["/api/read/v1/me"]);
  });

  it("human challenge is local in flag-on mode", async () => {
    const { client, fetchFn } = flagOnClient({});
    const challenge = await client.issueHumanChallenge();
    expect(challenge.challengeId).toMatch(/^local-math-v1:/);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("portal cognito first batch (W-001)", () => {
  const legalAgreement = {
    termsAccepted: true, privacyAccepted: true,
    termsVersion: "v1", privacyVersion: "v1",
  } as never;

  it.each([[201, false, true], [200, false, false], [201, true, false]] as const)(
    "legacy registration: only new HTTP 201 responses qualify (%i, %s)", async (status, replayed, expected) => {
      const session = {
        sessionRef: "portalctx_" + "a".repeat(64), transport: "cookie", userRef: "synthetic",
        authMethod: "password", issuedAt: "2026-01-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z",
      };
      const client = createHttpUserPortalClient({
        cognitoLoginEnabled: false,
        fetchFn: async () => Response.json({
          session, registration: {
            userRef: session.userRef, replayed,
            trial: { durationDays: 7, validUntil: session.expiresAt, accessRequestStatus: "not_required" },
          },
        }, { status }),
      });
      const result = await client.registerTrialAccount({
        email: "new@example.invalid", password: "synthetic", legalAgreement,
        emailVerification: { verificationRef: "verify_example", code: "123456" },
      });
      expect(result.registrationCreated).toBe(expected);
      expect(result.status).toBe("registered");
    },
  );

  it("registration: signUp -> confirm -> login -> provision -> session", async () => {
    const calls: string[] = [];
    const client = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoSignUp: async () => { calls.push("signUp"); },
      cognitoConfirmSignUp: async () => { calls.push("confirm"); },
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoWriteFetch: async (path, _token, key) => {
        calls.push(`${path}:${key.startsWith("registration-provision-")}`);
        return Response.json({ registration: { status: "registered", replayed: false } }, { status: 201 });
      },
      cognitoReadFetch: async () => meResponse(),
      cognitoMfaEnabled: async () => false,
    });
    const challenge = await client.requestRegistrationEmailVerification({
      email: "new@example.com", password: "pw",
    });
    expect(challenge.status).toBe("requested");
    const result = await client.registerTrialAccount({
      email: "new@example.com", password: "pw", legalAgreement,
      emailVerification: { verificationRef: "new@example.com", code: "123456" },
    });
    expect(result.status).toBe("registered");
    expect(result.registrationCreated).toBe(true);
    expect(calls).toEqual([
      "signUp", "confirm",
      "/api/write/v1/me/registration/provision:true",
    ]);
  });

  it.each([
    [200, true], [200, false], [201, true], [201, undefined],
  ] as const)("registration resume: successful login with no new conversion (%i, %s)", async (status, replayed) => {
    const client = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoConfirmSignUp: async () => {
        throw new Error("cognito_ConfirmSignUp_failed:NotAuthorizedException");
      },
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoWriteFetch: async () => Response.json({ registration: { status: "registered", replayed } }, { status }),
      cognitoReadFetch: async () => meResponse(),
    });
    const result = await client.registerTrialAccount({
      email: "new@example.com", password: "pw", legalAgreement,
      emailVerification: { verificationRef: "new@example.com", code: "123456" },
    });
    expect(result.status).toBe("registered");
    expect(result.registrationCreated).toBe(false);
  });

  it("subscription generate/reveal/reset map to BFF writes", async () => {
    const writes: string[] = [];
    const request = {
      id: "req-1", portalUserRef: "acct-synth-1", status: "delivered", plan: "monthly_basic",
      clientTarget: "clash", subscriptionUrl: "https://sub.example.invalid/x",
      createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    };
    const client = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch: async () => meResponse(),
      cognitoWriteFetch: async (path) => {
        writes.push(path);
        return new Response(JSON.stringify({ request }), { status: 200 });
      },
    });
    await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw", humanVerification,
    });
    await client.applyForSubscription({
      userRef: "acct-synth-1", sessionRef: "cognito_read_only",
      planId: "monthly_basic", clientTarget: "clash",
    } as never);
    await client.revealSubscription({
      userRef: "acct-synth-1", sessionRef: "cognito_read_only", requestRef: "req-1",
    } as never);
    await client.resetSubscriptionLink({
      userRef: "acct-synth-1", sessionRef: "cognito_read_only",
      requestRef: "req-1", idempotencyKey: "reset-key-1234567890",
    } as never);
    expect(writes).toEqual([
      "/api/write/v1/me/subscription/generate",
      "/api/write/v1/me/subscription/reveal",
      "/api/write/v1/me/subscription/reset",
    ]);
  });

  it("TOTP enrollment + security state use Cognito MFA", async () => {
    const client = createHttpUserPortalClient({
      cognitoLoginEnabled: true,
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch: async () => meResponse(),
      cognitoAssociateTotp: async () => "JBSWY3DPEHPK3PXP",
      cognitoVerifyTotp: async () => undefined,
      cognitoMfaEnabled: async () => true,
    });
    await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw", humanVerification,
    });
    const enrollment = await client.startAuthenticatorEnrollment({
      userRef: "acct-synth-1", sessionRef: "cognito_read_only",
    });
    expect(enrollment.manualKey).toBe("JBSWY3DPEHPK3PXP");
    expect(enrollment.otpauthUri).toContain("otpauth://totp/");
    const binding = await client.confirmAuthenticatorEnrollment({
      userRef: "acct-synth-1", sessionRef: "cognito_read_only",
      enrollmentRef: enrollment.enrollmentRef, totpCode: "123456",
    });
    expect(binding.method).toBe("totp");
    await expect(client.fetchSecurityState!({ sessionRef: "cognito_read_only" }))
      .resolves.toMatchObject({ authenticatorBound: true });
  });
});

describe("giftcard mall purchase BFF wiring (flag on)", () => {
  it("purchase/my-gifts/reissue forward to the write surface with the caller key", async () => {
    const fetchFn = vi.fn(async () => { throw new Error("bwh_must_not_be_called"); });
    const cognitoWriteFetch = vi.fn(async (path: string) => new Response(
      JSON.stringify(path.endsWith("/purchase")
        ? { purchase: {
            purchaseRef: "gcp_1", offerRef: "offer_30_100", priceCoins: 30,
            code: "A".repeat(32), claimEndAt: "2027-03-14T00:00:00.000Z",
            themeId: "tech-future", status: "pending", replayed: false,
          } }
        : { purchase: {
            purchaseRef: "gcp_1", code: "B".repeat(32),
            claimEndAt: "2027-03-14T00:00:00.000Z", status: "pending",
          } }),
      { status: 200, headers: { "content-type": "application/json" } },
    ));
    const cognitoGiftcardMyGiftsFetch = vi.fn(async () => new Response(
      JSON.stringify({ items: [], stats: { sent: 1, pending: 1, claimed: 0 } }),
      { status: 200, headers: { "content-type": "application/json" } },
    ));
    const client = createHttpUserPortalClient({
      fetchFn: fetchFn as never,
      cognitoLoginEnabled: true,
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch: async () => meResponse(),
      cognitoWriteFetch,
      cognitoGiftcardMyGiftsFetch,
    });
    const session = await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw", humanVerification,
    });
    if (session.status !== "authenticated_preview") throw new Error("expected session");
    const sessionRef = session.sessionRef ?? "cognito_read_only";
    const purchase = await client.giftcard.purchase!({
      sessionRef, offerRef: "offer_30_100", themeId: "tech-future",
      idempotencyKey: "giftcard-purchase-key-0001",
    });
    expect(purchase.code).toBe("A".repeat(32));
    expect(cognitoWriteFetch).toHaveBeenCalledWith(
      "/api/write/v1/me/giftcard/purchase", "tok",
      "giftcard-purchase-key-0001",
      { offerRef: "offer_30_100", themeId: "tech-future" },
    );
    const mine = await client.giftcard.myGifts!({ sessionRef });
    expect(mine.stats).toEqual({ sent: 1, pending: 1, claimed: 0 });
    expect(cognitoGiftcardMyGiftsFetch).toHaveBeenCalledWith(
      "/api/write/v1/me/giftcard/my-gifts", "tok",
    );
    const reissued = await client.giftcard.reissue!({
      sessionRef, purchaseRef: "gcp_1",
      idempotencyKey: "giftcard-reissue-key-00001",
    });
    expect(reissued.code).toBe("B".repeat(32));
    expect(cognitoWriteFetch).toHaveBeenCalledWith(
      "/api/write/v1/me/giftcard/my-gifts/gcp_1/reissue", "tok",
      "giftcard-reissue-key-00001", {},
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("ads consent write BFF wiring (flag on)", () => {
  function consentClient(writeBody: unknown, writeStatus = 200) {
    const fetchFn = vi.fn(async () => { throw new Error("bwh_must_not_be_called"); });
    const cognitoWriteFetch = vi.fn(async () => new Response(
      JSON.stringify(writeBody),
      { status: writeStatus, headers: { "content-type": "application/json" } },
    ));
    const cognitoReadFetch = vi.fn(async (path: string) => path === "/api/read/v1/me"
      ? meResponse()
      : new Response(JSON.stringify({
          consent: {
            decision: "denied", adUserData: false,
            adPersonalization: false, updatedAt: 1_798_000_000_000,
          },
        }), { status: 200, headers: { "content-type": "application/json" } }));
    const client = createHttpUserPortalClient({
      fetchFn: fetchFn as never,
      cognitoLoginEnabled: true,
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch,
      cognitoWriteFetch,
    });
    return { client, fetchFn, cognitoWriteFetch, cognitoReadFetch };
  }
  async function login(client: ReturnType<typeof consentClient>["client"]) {
    const session = await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw", humanVerification,
    });
    if (session.status !== "authenticated_preview") throw new Error("expected session");
    return session.sessionRef ?? "cognito_read_only";
  }

  it("posts only {decision} with a fresh Idempotency-Key and returns the confirmed state", async () => {
    const { client, fetchFn, cognitoWriteFetch } = consentClient({
      consent: {
        decision: "granted", adUserData: true,
        adPersonalization: false, updatedAt: 1_798_000_000_000,
      },
    });
    const sessionRef = await login(client);
    const state = await client.adsConsent!.setConsent({ sessionRef, adUserData: true });
    expect(state.decision).toBe("granted");
    expect(cognitoWriteFetch).toHaveBeenCalledTimes(1);
    const [path, token, key, body] = cognitoWriteFetch.mock.calls[0] as unknown as
      [string, string, string, Record<string, string>];
    expect(path).toBe("/api/write/v1/me/ads-consent");
    expect(token).toBe("tok");
    expect(key).toMatch(/^ads-consent-[A-Za-z0-9-]{16,}$/u);
    expect(body).toEqual({ decision: "granted" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("confirms via read-back when the write response has no consent projection", async () => {
    const { client, cognitoReadFetch } = consentClient({ ok: true });
    const sessionRef = await login(client);
    const state = await client.adsConsent!.setConsent({ sessionRef, adUserData: false });
    expect(state.decision).toBe("denied");
    expect(cognitoReadFetch.mock.calls.map((call) => call[0]))
      .toContain("/api/read/v1/me/ads-consent");
  });

  it("fails closed on a write error or a mismatched confirmation", async () => {
    const failing = consentClient({ error: "business_write_unavailable" }, 503);
    const failingRef = await login(failing.client);
    await expect(failing.client.adsConsent!.setConsent({
      sessionRef: failingRef, adUserData: true,
    })).rejects.toThrow();

    const mismatched = consentClient({
      consent: {
        decision: "denied", adUserData: false,
        adPersonalization: false, updatedAt: 1_798_000_000_000,
      },
    });
    const mismatchedRef = await login(mismatched.client);
    await expect(mismatched.client.adsConsent!.setConsent({
      sessionRef: mismatchedRef, adUserData: true,
    })).rejects.toThrow();
  });
});

describe("portal recharge create gate (flag on)", () => {
  const aggregateOrder = {
    orderRef: "pay-wechat-1", offerRef: "recharge-30", quoteVersion: 1,
    expectedPaidCoinUnits: 30, amountMinor: 3000, currency: "CNY",
    currencyExponent: 2, adapterKey: "xsd_v1", paymentMethod: "wechat_pay",
    status: "entry_ready", providerOrderRef: null,
    nextAction: {
      type: "redirect",
      url: "https://www.xsd8866.com/pay/synthetic-wechat",
      expiresAt: "2026-12-16T14:15:00.000Z",
      aggregateUrl:
        "https://agent-control.flinkvpn.com/pay/recharge/pay-wechat-1?t=synthetic-hmac",
    },
    walletOperationRef: null, walletLotRef: null,
    expiresAt: "2026-12-16T14:15:00.000Z",
    createdAt: "2026-12-16T14:00:00.000Z",
    updatedAt: "2026-12-16T14:00:00.000Z",
  };

  function rechargeClient() {
    const fetchFn = vi.fn(async () => { throw new Error("bwh_must_not_be_called"); });
    const cognitoWriteFetch = vi.fn(async () => new Response(
      JSON.stringify({ recharge: { order: aggregateOrder } }),
      { status: 201, headers: { "content-type": "application/json" } },
    ));
    const client = createHttpUserPortalClient({
      fetchFn: fetchFn as never,
      cognitoLoginEnabled: true,
      cognitoLogin: async () => ({ accessToken: "tok", expiresAtMs: 1_900_000_000_000 }),
      cognitoReadFetch: async () => meResponse(),
      cognitoWriteFetch,
      cognitoMfaEnabled: async () => false,
    });
    return { client, fetchFn, cognitoWriteFetch };
  }

  it("forwards paymentMethod to the BFF write surface with the caller key", async () => {
    const { client, fetchFn, cognitoWriteFetch } = rechargeClient();
    const session = await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw", humanVerification,
    });
    if (session.status !== "authenticated_preview") throw new Error("login failed");
    const order = await client.recharge.createOrder({
      sessionRef: session.sessionRef!,
      offerRef: "recharge-30",
      idempotencyKey: "portal_create_wechat_1",
      paymentMethod: "wechat_pay",
    });
    expect(order.paymentMethod).toBe("wechat_pay");
    expect(order.nextAction?.aggregateUrl).toBe(
      "https://agent-control.flinkvpn.com/pay/recharge/pay-wechat-1?t=synthetic-hmac",
    );
    expect(cognitoWriteFetch).toHaveBeenCalledExactlyOnceWith(
      "/api/write/v1/me/recharge/orders",
      "tok",
      "portal_create_wechat_1",
      { offerRef: "recharge-30", paymentMethod: "wechat_pay" },
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fails closed locally for a payment method the backend does not accept", async () => {
    const { client, cognitoWriteFetch } = rechargeClient();
    const session = await client.authenticate({
      mode: "password", accountId: "a@example.com", password: "pw", humanVerification,
    });
    if (session.status !== "authenticated_preview") throw new Error("login failed");
    await expect(client.recharge.createOrder({
      sessionRef: session.sessionRef!,
      offerRef: "recharge-30",
      idempotencyKey: "portal_create_paypal_1",
      paymentMethod: "paypal",
    })).rejects.toMatchObject({ code: "payment_recharge_request_failed" });
    expect(cognitoWriteFetch).not.toHaveBeenCalled();
  });
});
