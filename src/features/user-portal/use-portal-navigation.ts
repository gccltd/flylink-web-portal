import { useCallback, useEffect, useState } from "react";
import {
  readPortalLocation,
  writePortalLocation,
  type PortalLocation
} from "./portal-browser-session";
import type { PortalSession } from "./user-portal-types";

export type PortalView = PortalLocation["view"];
export type PortalOrderFilter = PortalLocation["orderFilter"];
export type PortalProfileSubview = PortalLocation["profileSubview"];

/**
 * Every view change lands at the top of the new view. Without this, the
 * previous view's scroll position carries over (and clamps to the new
 * view's max scroll), so a switch can land mid-page or at the bottom.
 * Both scrollers are reset: the document (mobile, where the body scrolls)
 * and .portal-v2-main (desktop, where the main column is the scroller).
 * Either one is a no-op on the form factor that does not use it.
 */
function resetPortalScrollPosition() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const main = document.querySelector(".portal-v2-main");
  if (main) main.scrollTop = 0;
  // Property assignment (not window.scrollTo) so the reset stays silent
  // in non-browser runtimes that stub scrollTo as not-implemented.
  // scrollingElement is null in some runtimes (jsdom); documentElement is
  // the document scroller in standards mode, which is what this app is.
  const scroller = document.scrollingElement ?? document.documentElement;
  scroller.scrollTop = 0;
}

export function usePortalNavigation(session: PortalSession | null) {
  const [activeView, setActiveView] = useState<PortalView>(() => readPortalLocation().view);
  const [orderCenterFilter, setOrderCenterFilter] = useState<PortalOrderFilter>(
    () => readPortalLocation().orderFilter
  );
  const [personalCenterSubview, setPersonalCenterSubview] = useState<PortalProfileSubview>(
    () => readPortalLocation().profileSubview
  );
  const [topbarUserMenuOpen, setTopbarUserMenuOpen] = useState(false);

  useEffect(() => {
    if (session) {
      writePortalLocation({
        view: activeView,
        orderFilter: orderCenterFilter,
        profileSubview: personalCenterSubview
      });
    }
  }, [activeView, orderCenterFilter, personalCenterSubview, session]);

  // Direct setActiveView calls from panels (e.g. dashboard shortcut
  // buttons) also change views, so the reset lives on the view itself,
  // not only on the navigate helpers below.
  useEffect(() => {
    resetPortalScrollPosition();
  }, [activeView]);

  const navigatePortalView = useCallback((view: PortalView) => {
    setOrderCenterFilter("all");
    if (view === "profile") {
      setPersonalCenterSubview("profile");
    }
    setActiveView(view);
    // Reset synchronously so the outgoing page is already at the top when
    // React swaps the content; the effect above covers the same change.
    resetPortalScrollPosition();
  }, []);

  const navigatePortalOrderFilter = useCallback((filter: PortalOrderFilter) => {
    setOrderCenterFilter(filter);
    setActiveView("orders");
    resetPortalScrollPosition();
  }, []);

  return {
    activeView,
    setActiveView,
    orderCenterFilter,
    setOrderCenterFilter,
    personalCenterSubview,
    setPersonalCenterSubview,
    topbarUserMenuOpen,
    setTopbarUserMenuOpen,
    navigatePortalView,
    navigatePortalOrderFilter
  };
}
