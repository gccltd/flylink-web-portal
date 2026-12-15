import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { UserPortalPage } from "../features/user-portal/user-portal-page";
import { UserRegistrationPage } from "../features/user-portal/user-registration-page";
import { createLocalUserPortalClient } from "../features/user-portal/user-portal-preview-client";
import type { PortalSession } from "../features/user-portal/user-portal-client";
import {
  isPortalRegistrationPath,
  isPortalWebPath,
  portalAssetPath,
  portalDeviceRedirectTarget,
  portalDisplayPreferenceHref,
  portalRoutePath,
  shouldForceMobileLayout
} from "../features/user-portal/portal-entry";

beforeEach(() => { vi.stubGlobal("BroadcastChannel", undefined); });
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("portal entry boundaries", () => {
  test("keeps explicit desktop and legacy portal routes distinct", () => {
    expect(isPortalWebPath("/web/")).toBe(true);
    expect(isPortalWebPath("/web/register/")).toBe(true);
    expect(isPortalWebPath("/portal/")).toBe(false);
    expect(isPortalRegistrationPath("/portal/register")).toBe(true);
    expect(isPortalRegistrationPath("/web/register")).toBe(true);
    expect(portalRoutePath("login", { pathname: "/web/" })).toBe("/web/");
    expect(portalRoutePath("register", { pathname: "/web/" })).toBe("/web/register/");
    expect(portalRoutePath("register", { pathname: "/portal/" })).toBe("/portal/register/");
  });

  test("dedicated web host is the desktop entry at the root path", () => {
    expect(isPortalWebPath("/", "web.gccwebos.com")).toBe(true);
    expect(isPortalWebPath("/", "mobile.gccwebos.com")).toBe(false);
    expect(isPortalRegistrationPath("/register")).toBe(true);
    const phone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile";
    const desktop = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
    expect(portalDeviceRedirectTarget(phone, { hostname: "web.gccwebos.com", pathname: "/" }))
      .toBe("https://mobile.flinkvpn.com/");
    expect(portalDeviceRedirectTarget(desktop, { hostname: "mobile.gccwebos.com", pathname: "/" }))
      .toBe("https://web.flinkvpn.com/");
    expect(portalDeviceRedirectTarget(desktop, { hostname: "web.gccwebos.com", pathname: "/" })).toBeNull();
    expect(portalDeviceRedirectTarget(phone, { hostname: "mobile.gccwebos.com", pathname: "/" })).toBeNull();
    expect(shouldForceMobileLayout(phone, { pathname: "/", search: "?_gl=1" })).toBe(true);
    expect(shouldForceMobileLayout(desktop, { pathname: "/web/" }, { maxTouchPoints: 0, viewportWidth: 1280 })).toBe(false);
  });

  test.each(["iPhone Mobile", "Android Mobile", "Macintosh"])("keeps Web claim and registration on the same origin for %s", (agent) => {
    const host = { hostname: "web.flinkvpn.com" };
    const signals = { maxTouchPoints: 5, coarsePointer: true };
    const hash = `#portal=redeem&code=${"G".repeat(32)}`;
    expect(portalRoutePath("register", { ...host, pathname: "/" })).toBe("/web/register/");
    for (const pathname of ["/", "/web/", "/web/register/", "/portal/register", "/register"]) {
      const entry = { ...host, pathname, search: "?display=auto" };
      expect(portalDeviceRedirectTarget(agent, { ...entry, hash }, signals)).toBeNull();
      expect(portalDeviceRedirectTarget(agent, { ...entry, hash: hash + "&opened=1" }, signals)).toBeNull();
    }
    expect(portalDeviceRedirectTarget(agent, { pathname: "/web/", hash: "#portal=redeem" }, signals)).toBeNull();
    expect(portalDeviceRedirectTarget(agent, { ...host, pathname: "/", hash: "#portal=wallet" }, signals))
      .toBe("https://mobile.flinkvpn.com/#portal=wallet");
    expect(portalDeviceRedirectTarget(agent, { ...host, pathname: "/web/register/" }, signals))
      .toBe("https://mobile.flinkvpn.com/portal/register");
  });

  test.each([false, true])("registration preserves the claim code; legacy opened hint is dropped (opened=%s)", (opened) => {
    const hash = `#portal=redeem&code=${"G".repeat(32)}`;
    window.history.replaceState(null, "", "/web/register/" + hash + (opened ? "&opened=1" : ""));
    render(<UserRegistrationPage portalClient={createLocalUserPortalClient()} />);
    expect(screen.getByRole("link", { name: /登录|Sign in/ }).getAttribute("href")).toBe("/web/" + hash);
  });

  test("scanned claim link on mobile host or root entry routes to Web claim", () => {
    const hash = `#portal=redeem&code=${"G".repeat(32)}`;
    expect(portalDeviceRedirectTarget("iPhone Mobile",
      { hostname: "mobile.flinkvpn.com", pathname: "/", hash })).toBe(`https://web.flinkvpn.com/${hash}`);
    expect(portalDeviceRedirectTarget("Android Mobile",
      { hostname: "flinkvpn.com", pathname: "/", hash })).toBe(`/web/${hash}`);
    expect(portalDeviceRedirectTarget("iPhone Mobile",
      { hostname: "mobile.flinkvpn.com", pathname: "/portal/register", hash: hash + "&opened=1" }))
      .toBe(`https://web.flinkvpn.com/web/register/${hash}&opened=1`);
  });

  test("maps desktop display choices to the mobile entry without dropping state", () => {
    const location = {
      pathname: "/web/",
      search: "?tenant=demo&display=auto&view=orders",
      hash: "#/wallet"
    };
    expect(portalDisplayPreferenceHref("mobile", location)).toBe(
      "/?tenant=demo&view=orders&display=mobile#/wallet"
    );
    expect(portalDisplayPreferenceHref("auto", {
      ...location,
      pathname: "/web/register/"
    })).toBe("/portal/register?tenant=demo&view=orders&display=auto#/wallet");
  });

  test("prefixes public assets only for the desktop artifact", () => {
    expect(portalAssetPath("payment-alipay-icon.png", { pathname: "/web/" })).toBe(
      "/web/payment-alipay-icon.png"
    );
    expect(portalAssetPath("guide/clash-system-proxy.png", { pathname: "/portal/" })).toBe(
      "/guide/clash-system-proxy.png"
    );
  });

  test.each(["zh", "en"])("hides display switches across desktop login, registration and signed-in shell (%s)", async (locale) => {
    window.localStorage.setItem("gccwebos-site-locale", locale);
    const expectNoDisplaySwitch = () => {
      expect(document.querySelector(".portal-display-links")).toBeNull();
      expect(screen.queryByRole("navigation", { name: /显示模式|Display mode/ })).toBeNull();
    };
    window.history.replaceState(null, "", "/web/");
    render(<UserPortalPage portalClient={createLocalUserPortalClient()} />);
    await screen.findByRole("heading", { name: /账号登录|Sign in to GCC WebOS/ });
    expectNoDisplaySwitch();

    cleanup();
    window.history.replaceState(null, "", "/web/register/");
    render(<UserRegistrationPage portalClient={createLocalUserPortalClient()} />);
    await screen.findByRole("heading", { name: /创建你的账户|Create your account/ });
    expectNoDisplaySwitch();

    cleanup();
    const session: PortalSession = {
      status: "authenticated_preview", transport: "cookie",
      sessionRef: `portalctx_${"a".repeat(64)}`, userRef: "synthetic_display_test",
      displayName: "Display test", authMode: "password", registeredAt: "2026-09-20T00:00:00.000Z",
      safety: { noAdminApi: true, noPublicAuthActivated: true, noRawPasswordReturned: true }
    };
    window.history.replaceState(null, "", "/web/#portal=start");
    render(<UserPortalPage portalClient={{ ...createLocalUserPortalClient(), restoreSession: async () => session }} />);
    expectNoDisplaySwitch(); // Includes the initial restoring state.
    await screen.findByRole("navigation", { name: /用户中心导航|User center navigation/ });
    expectNoDisplaySwitch();
  });
});
