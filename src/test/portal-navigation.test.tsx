import { afterEach, expect, test } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { giftcardReturnHash, parsePortalHash, readPortalLocation, redeemReturnHash } from "../features/user-portal/portal-browser-session";
import { GIFTCARD_DEFAULT_THEME } from "../features/user-portal/giftcard/giftcard-theme";
import type { PortalSession } from "../features/user-portal/user-portal-types";
import { usePortalNavigation } from "../features/user-portal/use-portal-navigation";

const session = {
  status: "authenticated_preview",
  sessionRef: `portalctx_${"a".repeat(64)}`,
  transport: "cookie",
  expiresAt: "2027-01-01T00:00:00.000Z",
  userRef: "account_test",
  displayName: "Test Account",
  authMode: "password",
  registeredAt: "2026-11-19T00:00:00.000Z",
  safety: {
    noAdminApi: true,
    noPublicAuthActivated: true,
    noRawPasswordReturned: true
  }
} satisfies PortalSession;

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

test("restores allowlisted navigation and writes URL state only for an authenticated session", () => {
  window.history.replaceState(null, "", "/#portal=orders&orders=coin_recharge");

  const { result, rerender } = renderHook(
    ({ currentSession }) => usePortalNavigation(currentSession),
    { initialProps: { currentSession: null as PortalSession | null } }
  );

  expect(result.current.activeView).toBe("orders");
  expect(result.current.orderCenterFilter).toBe("coin_recharge");

  act(() => result.current.setActiveView("wallet"));
  expect(window.location.hash).toBe("#portal=orders&orders=coin_recharge");

  rerender({ currentSession: session });
  expect(window.location.hash).toBe("#portal=wallet");
  expect(readPortalLocation().view).toBe("wallet");

  act(() => {
    result.current.setActiveView("profile");
  });
  // The merged account & security page has no subviews, so the profile
  // hash carries no profile parameter.
  expect(window.location.hash).toBe("#portal=profile");
});

test("claim progress survives login and guest refresh, while sign-in strips the code and hint", () => {
  const code = "A".repeat(32);
  window.history.replaceState(null, "", "/web/?display=auto" + giftcardReturnHash(code, false));
  const { result, rerender } = renderHook(
    ({ currentSession }) => usePortalNavigation(currentSession),
    { initialProps: { currentSession: null as PortalSession | null } }
  );
  expect(result.current.redeemOpened).toBe(false);
  act(() => result.current.markRedeemOpened());
  expect(window.location.search).toBe("?display=auto");
  expect(redeemReturnHash()).toBe(`#portal=redeem&code=${code}&opened=1`);
  const refreshed = renderHook(() => usePortalNavigation(null));
  expect(refreshed.result.current.redeemOpened).toBe(true);
  refreshed.unmount();
  rerender({ currentSession: session });
  expect(window.location.hash).toBe("#portal=redeem");
  expect(result.current.redeemCode).toBe(code);
  expect(result.current.redeemOpened).toBe(true);
  rerender({ currentSession: null });
  expect(window.location.hash).toBe("#portal=redeem");
});

test("typed codes and previews stay in memory, follow the same card and reset on change or consumption", () => {
  const preview = {
    kind: "coins" as const, audience: "all", title: "Test", claimEndAt: "2027-01-01T00:00:00.000Z",
    amountUnits: 500, expiryDays: 7, plan: null, monthlyTrafficGb: null, durationDays: null,
    theme: GIFTCARD_DEFAULT_THEME
  };
  window.history.replaceState(null, "", "/web/#portal=redeem");
  const { result } = renderHook(() => usePortalNavigation(null));
  act(() => result.current.captureRedeemCode("A".repeat(32)));
  const first = result.current;
  act(() => {
    first.markRedeemOpened();
    first.setRedeemPreview(preview);
    first.captureRedeemCode("A".repeat(32));
  });
  expect(result.current.redeemOpened).toBe(true);
  expect(result.current.redeemPreview).toBe(preview);
  expect(window.location.hash).toBe("#portal=redeem");
  act(() => {
    result.current.captureRedeemCode("B".repeat(32));
    first.markRedeemOpened();
    first.setRedeemPreview(preview);
  });
  expect(result.current.redeemOpened).toBe(false);
  expect(result.current.redeemPreview).toBeNull();
  act(() => {
    result.current.markRedeemOpened();
    result.current.setRedeemPreview(preview);
    result.current.clearRedeemCode();
  });
  expect(result.current.redeemCode).toBeNull();
  expect(result.current.redeemOpened).toBe(false);
  expect(result.current.redeemPreview).toBeNull();
});

test("opened is a presentation hint only for a well-formed gift link", () => {
  const hash = giftcardReturnHash("A".repeat(32), false);
  expect(giftcardReturnHash("short", true)).toBe("#portal=redeem");
  expect(parsePortalHash("#portal=wallet&opened=1").view).toBe("start");
  for (const candidate of ["#portal=redeem&opened=1", "#portal=redeem&code=short&opened=1",
    hash + "&opened=true", hash + "&opened=1&opened=0"]) {
    expect(parsePortalHash(candidate).redeemOpened).toBeUndefined();
  }
});

test("view changes reset the scroll position to the top", () => {
  // A desktop-style inner scroller alongside the document scroller: the
  // reset must clear both, whichever form factor is active.
  const main = document.createElement("main");
  main.className = "portal-v2-main";
  document.body.appendChild(main);
  try {
    const { result } = renderHook(() => usePortalNavigation(session));
    document.documentElement.scrollTop = 500;
    main.scrollTop = 250;
    act(() => result.current.navigatePortalView("orders"));
    expect(document.documentElement.scrollTop).toBe(0);
    expect(main.scrollTop).toBe(0);
    document.documentElement.scrollTop = 300;
    main.scrollTop = 120;
    // Direct setActiveView calls from panels change views too, so the
    // reset lives on the view itself, not only on the navigate helpers.
    act(() => result.current.setActiveView("wallet"));
    expect(document.documentElement.scrollTop).toBe(0);
    expect(main.scrollTop).toBe(0);
    document.documentElement.scrollTop = 200;
    act(() => result.current.navigatePortalOrderFilter("coin_recharge"));
    expect(document.documentElement.scrollTop).toBe(0);
  } finally {
    main.remove();
    document.documentElement.scrollTop = 0;
  }
});

test("navigation helpers reset dependent state and keep the topbar menu local", () => {
  const { result } = renderHook(() => usePortalNavigation(session));

  act(() => result.current.navigatePortalOrderFilter("coin_recharge"));
  expect(result.current.activeView).toBe("orders");
  expect(result.current.orderCenterFilter).toBe("coin_recharge");

  act(() => result.current.navigatePortalView("profile"));
  expect(result.current.activeView).toBe("profile");
  expect(result.current.orderCenterFilter).toBe("all");
  expect(window.location.hash).toBe("#portal=profile");

  act(() => result.current.setTopbarUserMenuOpen(true));
  expect(result.current.topbarUserMenuOpen).toBe(true);
});
