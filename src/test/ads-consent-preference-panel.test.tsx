import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdsConsentPreferencePanel } from "../features/ads-consent-preference-panel";
import {
  clearAdsClickData,
  clearPortalAdsServerConsent,
  PORTAL_ADS_CLICK_STORAGE_KEY,
  readAdsUserDataConsent,
  readPortalAdsClickForPurchase,
  setAdsUserDataConsent,
  writeAdsConsentHandoff
} from "../features/ads-attribution";
import type { PortalAdsConsentClient } from "../features/user-portal/user-portal-client";

const CONSENT_COOKIE = "gccwebos-ad-user-data-consent-v1";
const sessionRef = `portalctx_${"c".repeat(64)}`;

function consentState(decision: "unknown" | "granted" | "denied") {
  return {
    decision,
    adUserData: decision === "unknown" ? null : decision === "granted",
    adPersonalization: false as const,
    updatedAt: decision === "unknown" ? null : 1_798_000_000_000
  };
}

async function sleep(ms: number) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

beforeEach(() => {
  vi.stubEnv("VITE_PUBLIC_ADS_CLICK_BINDING_ENABLED", "true");
  clearAdsClickData();
  clearPortalAdsServerConsent();
  window.sessionStorage.clear();
  document.cookie = `${CONSENT_COOKIE}=; Path=/; Max-Age=0`;
});

afterEach(() => {
  cleanup();
  clearAdsClickData();
  window.sessionStorage.clear();
  document.cookie = `${CONSENT_COOKIE}=; Path=/; Max-Age=0`;
  vi.unstubAllEnvs();
});

describe("Ads consent preference panel", () => {
  test("site surface requires an explicit choice and supports later withdrawal", async () => {
    const { rerender } = render(
      <AdsConsentPreferencePanel locale="zh" surface="site" openSignal={0} />
    );

    expect(screen.getByText("隐私与 Cookie")).toBeInTheDocument();
    expect(screen.getByText("用于衡量广告效果。未同意时只发送不存 Cookie 的匿名信号；同意后才存广告 Cookie。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "了解更多" }));
    expect(screen.getByText(/GCLID/u)).toBeInTheDocument();
    expect(screen.getByText(/不启用个性化广告/u)).toBeInTheDocument();
    // Advanced Consent Mode copy: cookieless ping before consent,
    // ad cookies only after consent (zh + en surfaces share this).
    expect(screen.getByText(/未同意或拒绝时.*不存 Cookie.*匿名衡量信号/u)).toBeInTheDocument();
    expect(screen.getByText(/只有同意后才会存广告 Cookie/u)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "同意" }));
    expect(readAdsUserDataConsent()).toBe("granted");
    await waitFor(() => expect(screen.queryByText("隐私与 Cookie")).toBeNull());

    // Footer-style reopen shows the confirmed state, then withdrawal.
    rerender(<AdsConsentPreferencePanel locale="zh" surface="site" openSignal={1} />);
    expect(await screen.findByText("已同意：广告 Cookie 已开启，用于衡量广告效果。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "修改" }));
    fireEvent.click(screen.getByRole("button", { name: "拒绝" }));
    expect(readAdsUserDataConsent()).toBe("denied");
    await waitFor(() => expect(screen.queryByText("隐私与 Cookie")).toBeNull());
    // Decision changes are wired to gtag consent updates: granted
    // on allow, then denied on withdrawal.
    const layer = (window as unknown as { dataLayer: unknown[][] }).dataLayer;
    const updates = layer.filter((e) => e[0] === "consent" && e[1] === "update")
      .map((e) => (e[2] as { ad_storage: string }).ad_storage);
    expect(updates.slice(-2)).toEqual(["granted", "denied"]);
  });

  test("Portal unknown with a granted site cookie adopts it without a second prompt and syncs to the account", async () => {
    expect(setAdsUserDataConsent("granted")).toBe(true);
    writeAdsConsentHandoff("granted");
    const client: PortalAdsConsentClient = {
      getConsent: vi.fn(async () => consentState("unknown")),
      setConsent: vi.fn(async () => consentState("granted"))
    };
    render(
      <AdsConsentPreferencePanel
        locale="zh"
        surface="portal"
        sessionRef={sessionRef}
        accountKey="acct-synth-a"
        adsConsentClient={client}
      />
    );

    // Silent read first: nothing shown while loading / delaying.
    expect(screen.queryByText("隐私与 Cookie")).toBeNull();
    await waitFor(() => expect(client.setConsent).toHaveBeenCalledWith({ sessionRef, adUserData: true }));
    await sleep(1250);
    // Consented once (registration page cookie): no second prompt.
    expect(screen.queryByText("隐私与 Cookie")).toBeNull();
    expect(client.getConsent).toHaveBeenCalledWith({ sessionRef });
    expect(readAdsUserDataConsent()).toBe("granted");
  });

  test("Portal granted does not auto-prompt; footer reopen can modify to denied", async () => {
    let decision: "granted" | "denied" = "granted";
    const client: PortalAdsConsentClient = {
      getConsent: vi.fn(async () => consentState(decision)),
      setConsent: vi.fn(async ({ adUserData }) => {
        decision = adUserData ? "granted" : "denied";
        return consentState(decision);
      })
    };
    const props = {
      locale: "zh" as const,
      surface: "portal" as const,
      sessionRef,
      accountKey: "acct-synth-a",
      adsConsentClient: client
    };
    const { rerender } = render(<AdsConsentPreferencePanel {...props} openSignal={0} />);
    await sleep(1250);
    expect(screen.queryByText("隐私与 Cookie")).toBeNull();

    rerender(<AdsConsentPreferencePanel {...props} openSignal={1} />);
    expect(await screen.findByText("已同意：广告 Cookie 已开启，用于衡量广告效果。")).toBeInTheDocument();
    // Manual open re-reads the real server state.
    expect(client.getConsent).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "修改" }));
    fireEvent.click(screen.getByRole("button", { name: "拒绝" }));
    await waitFor(() => expect(screen.queryByText("隐私与 Cookie")).toBeNull());
    expect(client.setConsent).toHaveBeenCalledWith({ sessionRef, adUserData: false });
    expect(decision).toBe("denied");
  });

  test("Portal denied does not auto-prompt; footer reopen shows closed state", async () => {
    const client: PortalAdsConsentClient = {
      getConsent: vi.fn(async () => consentState("denied")),
      setConsent: vi.fn(async () => consentState("granted"))
    };
    const props = {
      locale: "zh" as const,
      surface: "portal" as const,
      sessionRef,
      accountKey: "acct-synth-a",
      adsConsentClient: client
    };
    const { rerender } = render(<AdsConsentPreferencePanel {...props} openSignal={0} />);
    await sleep(1250);
    expect(screen.queryByText("隐私与 Cookie")).toBeNull();
    rerender(<AdsConsentPreferencePanel {...props} openSignal={1} />);
    expect(await screen.findByText("已拒绝：不存广告 Cookie，仅发送匿名衡量信号。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "修改" })).toBeInTheDocument();
  });

  test.each(["focus", "pageshow", "visibilitychange"] as const)(
    "Portal revocation in another tab suspends attribution on %s without remounting",
    async (eventName) => {
      expect(setAdsUserDataConsent("granted")).toBe(true);
      let serverDecision: "granted" | "denied" = "granted";
      const client: PortalAdsConsentClient = {
        getConsent: vi.fn(async () => consentState(serverDecision)),
        setConsent: vi.fn(async () => consentState("denied"))
      };
      render(
        <AdsConsentPreferencePanel
          locale="zh"
          surface="portal"
          sessionRef={sessionRef}
          accountKey="acct-synth-a"
          adsConsentClient={client}
        />
      );
      await waitFor(() => expect(client.getConsent).toHaveBeenCalledTimes(1));
      window.sessionStorage.setItem(PORTAL_ADS_CLICK_STORAGE_KEY, JSON.stringify({
        type: "gclid",
        value: "synthetic_cross_tab_click",
        clickAt: Date.now()
      }));
      expect(readPortalAdsClickForPurchase(sessionRef)).toMatchObject({
        value: "synthetic_cross_tab_click"
      });

      serverDecision = "denied";
      act(() => {
        if (eventName === "visibilitychange") {
          document.dispatchEvent(new Event(eventName));
        } else {
          window.dispatchEvent(new Event(eventName));
        }
      });
      // Attribution suspends synchronously, before the GET resolves.
      expect(readPortalAdsClickForPurchase(sessionRef)).toBeNull();
      await waitFor(() => expect(client.getConsent).toHaveBeenCalledTimes(2));
      expect(window.sessionStorage.getItem(PORTAL_ADS_CLICK_STORAGE_KEY)).toBeNull();
      // Confirmed account decision syncs back to the site cookie.
      expect(readAdsUserDataConsent()).toBe("denied");
      // A confirmed decision never auto-prompts.
      expect(screen.queryByText("隐私与 Cookie")).toBeNull();
    }
  );

  test("Portal choice is only reflected after the server confirms", async () => {
    let resolveWrite!: (value: ReturnType<typeof consentState>) => void;
    const client: PortalAdsConsentClient = {
      getConsent: vi.fn(async () => consentState("unknown")),
      setConsent: vi.fn(() => new Promise<ReturnType<typeof consentState>>((resolve) => {
        resolveWrite = resolve;
      }))
    };
    render(
      <AdsConsentPreferencePanel
        locale="zh"
        surface="portal"
        sessionRef={sessionRef}
        accountKey="acct-synth-a"
        adsConsentClient={client}
      />
    );
    expect(await screen.findByText("用于衡量广告效果。未同意时只发送不存 Cookie 的匿名信号；同意后才存广告 Cookie。", {}, { timeout: 3000 }))
      .toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "同意" }));
    // No optimistic update while the write is in flight.
    expect(screen.getByText("用于衡量广告效果。未同意时只发送不存 Cookie 的匿名信号；同意后才存广告 Cookie。")).toBeInTheDocument();
    expect(screen.queryByText("已同意：广告 Cookie 已开启，用于衡量广告效果。")).toBeNull();
    await act(async () => { resolveWrite(consentState("granted")); });
    await waitFor(() => expect(screen.queryByText("隐私与 Cookie")).toBeNull());
    expect(client.setConsent).toHaveBeenCalledWith({ sessionRef, adUserData: true });
  });

  test("Portal save failure honours the explicit choice locally and closes without re-prompting", async () => {
    let attempts = 0;
    const client: PortalAdsConsentClient = {
      getConsent: vi.fn(async () => consentState("unknown")),
      setConsent: vi.fn(async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("offline");
        return consentState("denied");
      })
    };
    render(
      <AdsConsentPreferencePanel
        locale="zh"
        surface="portal"
        sessionRef={sessionRef}
        accountKey="acct-synth-a"
        adsConsentClient={client}
      />
    );
    expect(await screen.findByText("用于衡量广告效果。未同意时只发送不存 Cookie 的匿名信号；同意后才存广告 Cookie。", {}, { timeout: 3000 }))
      .toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "拒绝" }));
    // Account save failed: choice persists in the cookie, panel
    // closes, no save-failure alert, no second prompt.
    await waitFor(() => expect(screen.queryByText("隐私与 Cookie")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(readAdsUserDataConsent()).toBe("denied");
    expect(attempts).toBe(1);
  });

  test("Portal read failure is unavailable, never disguised as not selected, and retry recovers", async () => {
    let reads = 0;
    const client: PortalAdsConsentClient = {
      getConsent: vi.fn(async () => {
        reads += 1;
        if (reads === 1) throw new Error("offline");
        return consentState("unknown");
      }),
      setConsent: vi.fn(async () => consentState("denied"))
    };
    render(
      <AdsConsentPreferencePanel
        locale="zh"
        surface="portal"
        sessionRef={sessionRef}
        accountKey="acct-synth-a"
        adsConsentClient={client}
      />
    );
    expect(await screen.findByText("读取失败，请稍后重试。", {}, { timeout: 3000 }))
      .toBeInTheDocument();
    expect(screen.queryByText("用于衡量广告效果。未同意时只发送不存 Cookie 的匿名信号；同意后才存广告 Cookie。")).toBeNull();
    expect(screen.queryByRole("button", { name: "同意" })).toBeNull();
    expect(readPortalAdsClickForPurchase(sessionRef)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("用于衡量广告效果。未同意时只发送不存 Cookie 的匿名信号；同意后才存广告 Cookie。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "同意" })).toBeInTheDocument();
  });

  test("X only closes: no server write, no auto re-prompt this session, footer can reopen", async () => {
    const client: PortalAdsConsentClient = {
      getConsent: vi.fn(async () => consentState("unknown")),
      setConsent: vi.fn(async () => consentState("denied"))
    };
    const props = {
      locale: "zh" as const,
      surface: "portal" as const,
      sessionRef,
      accountKey: "acct-synth-a",
      adsConsentClient: client
    };
    const { rerender, unmount } = render(
      <AdsConsentPreferencePanel {...props} openSignal={0} />
    );
    expect(await screen.findByText("用于衡量广告效果。未同意时只发送不存 Cookie 的匿名信号；同意后才存广告 Cookie。", {}, { timeout: 3000 }))
      .toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "关闭弹窗" }));
    await waitFor(() => expect(screen.queryByText("隐私与 Cookie")).toBeNull());
    expect(client.setConsent).not.toHaveBeenCalled();

    act(() => { window.dispatchEvent(new Event("focus")); });
    await sleep(300);
    expect(screen.queryByText("隐私与 Cookie")).toBeNull();

    // Same browser session, fresh mount (page switch / refresh):
    // still no automatic prompt.
    unmount();
    const second = render(<AdsConsentPreferencePanel {...props} openSignal={0} />);
    await sleep(1250);
    expect(screen.queryByText("隐私与 Cookie")).toBeNull();
    expect(client.setConsent).not.toHaveBeenCalled();

    // Footer entry still reopens it manually.
    second.rerender(<AdsConsentPreferencePanel {...props} openSignal={1} />);
    expect(await screen.findByText("用于衡量广告效果。未同意时只发送不存 Cookie 的匿名信号；同意后才存广告 Cookie。")).toBeInTheDocument();
    expect(rerender).toBeDefined();
  });

  test("account switch re-reads the server decision", async () => {
    const client: PortalAdsConsentClient = {
      getConsent: vi.fn(async () => consentState("granted")),
      setConsent: vi.fn(async () => consentState("denied"))
    };
    const base = {
      locale: "zh" as const,
      surface: "portal" as const,
      sessionRef,
      adsConsentClient: client
    };
    const { rerender } = render(
      <AdsConsentPreferencePanel {...base} accountKey="acct-synth-a" />
    );
    await waitFor(() => expect(client.getConsent).toHaveBeenCalledTimes(1));
    rerender(<AdsConsentPreferencePanel {...base} accountKey="acct-synth-b" />);
    await waitFor(() => expect(client.getConsent).toHaveBeenCalledTimes(2));
  });

  test("unsupported surface shows no fake controls on manual open", async () => {
    const { rerender } = render(
      <AdsConsentPreferencePanel locale="zh" surface="portal" openSignal={0} />
    );
    await sleep(200);
    expect(screen.queryByText("隐私与 Cookie")).toBeNull();
    rerender(<AdsConsentPreferencePanel locale="zh" surface="portal" openSignal={1} />);
    expect(await screen.findByText("当前环境暂不支持此设置。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "同意" })).toBeNull();
    expect(screen.queryByRole("button", { name: "拒绝" })).toBeNull();
  });

  test("does not render while the public feature gate is disabled", () => {
    vi.stubEnv("VITE_PUBLIC_ADS_CLICK_BINDING_ENABLED", "false");
    const { container } = render(<AdsConsentPreferencePanel locale="en" />);
    expect(container.firstChild).toBeNull();
  });
});
