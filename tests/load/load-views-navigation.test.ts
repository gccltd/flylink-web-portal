// Load-state audit, Phase 2 track A.
//
// View inventory, verified against source (HEAD 7e50086):
//   src/features/user-portal/portal-browser-session.ts — VIEWS const
//   src/features/user-portal/user-portal-page.tsx — activeView rendering
// There is NO router library and NO "commerce" view: the shop is
// `marketplace`, and register is a separate page (UserRegistrationPage),
// not a portal view. `usage` renders through the dashboard shell.
// `profile` is the merged account & security page (legacy
// `profile=profile|security` hash param is accepted but ignored).
import { describe, expect, test } from "vitest";

import {
  readPortalLocation,
  writePortalLocation,
  type PortalLocation
} from "../../src/features/user-portal/portal-browser-session";

const ALL_VIEWS = [
  "start",
  "dashboard",
  "usage",
  "marketplace",
  "orders",
  "wallet",
  "referrals",
  "profile",
  "settings",
  "support"
] as const;

function setHash(hash: string) {
  window.location.hash = hash;
}

describe("portal view inventory (hash routing, no router library)", () => {
  test.each(ALL_VIEWS)("`#portal=%s` resolves to view %s", (view) => {
    setHash(`#portal=${view}`);
    expect(readPortalLocation()).toEqual({ view, orderFilter: "all" });
  });

  test("no hash defaults to the start (guide) view", () => {
    setHash("");
    expect(readPortalLocation()).toEqual({ view: "start", orderFilter: "all" });
  });

  test("unknown view falls back to start instead of rendering nothing", () => {
    setHash("#portal=commerce");
    expect(readPortalLocation().view).toBe("start");
    setHash("#portal=register");
    expect(readPortalLocation().view).toBe("start");
  });

  test("unknown hash key falls back to start (no deep-link smuggling)", () => {
    setHash("#portal=wallet&evil=1");
    expect(readPortalLocation()).toEqual({ view: "start", orderFilter: "all" });
  });

  test.each(["all", "coins_consumption", "coin_recharge", "plans_services"] as const)(
    "orders view accepts filter %s",
    (orderFilter) => {
      setHash(`#portal=orders&orders=${orderFilter}`);
      expect(readPortalLocation()).toEqual({ view: "orders", orderFilter });
    }
  );

  test("unknown orders filter falls back to the default location", () => {
    setHash("#portal=orders&orders=bogus");
    expect(readPortalLocation()).toEqual({ view: "start", orderFilter: "all" });
  });

  test("legacy profile=security param still lands on the merged profile view", () => {
    setHash("#portal=profile&profile=security");
    expect(readPortalLocation().view).toBe("profile");
    setHash("#portal=profile&profile=bogus");
    expect(readPortalLocation()).toEqual({ view: "start", orderFilter: "all" });
  });

  test("writePortalLocation round-trips view + orders filter through the hash", () => {
    const location: PortalLocation = { view: "orders", orderFilter: "coin_recharge" };
    writePortalLocation(location);
    expect(readPortalLocation()).toEqual(location);
    expect(window.location.hash).toContain("portal=orders");
    expect(window.location.hash).toContain("orders=coin_recharge");
  });

  test("writePortalLocation omits the orders param for non-orders views", () => {
    writePortalLocation({ view: "wallet", orderFilter: "all" });
    expect(readPortalLocation()).toEqual({ view: "wallet", orderFilter: "all" });
    expect(window.location.hash).not.toContain("orders=");
  });
});
