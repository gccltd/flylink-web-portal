import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import type { PortalGiftcardPreview } from "./giftcard/giftcard-client";
import {
  giftcardReturnHash,
  readPortalLocation,
  writePortalLocation,
  type PortalLocation
} from "./portal-browser-session";
import type { PortalSession } from "./user-portal-types";

export type PortalView = PortalLocation["view"];
export type PortalOrderFilter = PortalLocation["orderFilter"];

type RedeemState = {
  code: string | null;
  opened: boolean;
  preview: PortalGiftcardPreview | null;
};
const EMPTY_REDEEM: RedeemState = { code: null, opened: false, preview: null };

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
  // Gift card code captured from a `#portal=redeem&code=…` link. It
  // survives the login/registration round-trip in state while
  // writePortalLocation strips it from the URL; the redeem panel clears
  // it once the code has been consumed.
  const [redeem, setRedeem] = useState<RedeemState>(() => {
    const location = readPortalLocation();
    return { code: location.redeemCode ?? null, opened: Boolean(location.redeemOpened), preview: null };
  });
  const { code: redeemCode, opened: redeemOpened, preview: redeemPreview } = redeem;
  const [topbarUserMenuOpen, setTopbarUserMenuOpen] = useState(false);

  useEffect(() => {
    if (session) {
      writePortalLocation({
        view: activeView,
        orderFilter: orderCenterFilter
      });
    }
  }, [activeView, orderCenterFilter, session]);

  useEffect(() => {
    if (session || activeView !== "redeem" || !redeemCode || !redeemOpened) return;
    // A guest can refresh an opened claim link. Never add a typed code to
    // the address bar, or restore one stripped on sign-in.
    const location = readPortalLocation();
    if (location.redeemCode === redeemCode && !location.redeemOpened) {
      window.history.replaceState(window.history.state, "", giftcardReturnHash(redeemCode, true));
    }
  }, [activeView, redeemCode, redeemOpened, session]);

  // Direct setActiveView calls from panels (e.g. dashboard shortcut
  // buttons) also change views, so the reset lives on the view itself,
  // not only on the navigate helpers below. Guide center <-> setup
  // wizard transitions keep the guide's scroll position so returning
  // lands where the user left off.
  const previousViewRef = useRef<PortalView>(activeView);
  const guideScrollRef = useRef(0);
  useEffect(() => {
    const previous = previousViewRef.current;
    previousViewRef.current = activeView;
    if (previous === "start" && activeView === "setup") {
      const main = document.querySelector(".portal-v2-main");
      guideScrollRef.current = main?.scrollTop
        ?? (document.scrollingElement ?? document.documentElement).scrollTop;
      resetPortalScrollPosition();
      return;
    }
    if (previous === "setup" && activeView === "start") {
      const restore = guideScrollRef.current;
      window.requestAnimationFrame(() => {
        const main = document.querySelector(".portal-v2-main");
        if (main) main.scrollTop = restore;
        (document.scrollingElement ?? document.documentElement).scrollTop = restore;
      });
      return;
    }
    resetPortalScrollPosition();
  }, [activeView]);

  const navigatePortalView = useCallback((view: PortalView) => {
    setOrderCenterFilter("all");
    setActiveView((current) => {
      // Guide <-> setup keeps scroll handling in the effect above.
      const guideSetupPair = (current === "start" && view === "setup")
        || (current === "setup" && view === "start");
      if (!guideSetupPair) resetPortalScrollPosition();
      return view;
    });
  }, []);

  const navigatePortalOrderFilter = useCallback((filter: PortalOrderFilter) => {
    setOrderCenterFilter(filter);
    setActiveView("orders");
    resetPortalScrollPosition();
  }, []);

  const clearRedeemCode = useCallback(() => setRedeem(EMPTY_REDEEM), []);
  // A code typed on the public claim landing joins the same captured
  // state as a link code, so the login/registration round-trip and the
  // redeem panel prefill treat both identically.
  const captureRedeemCode = useCallback((code: string) => {
    setRedeem((current) => current.code === code ? current : { ...EMPTY_REDEEM, code });
  }, []);
  const markRedeemOpened = useCallback(() => {
    setRedeem((current) => !redeemCode || current.code !== redeemCode || current.opened
      ? current : { ...current, opened: true });
  }, [redeemCode]);
  const setRedeemPreview = useCallback((update: SetStateAction<PortalGiftcardPreview | null>) => {
    setRedeem((current) => {
      if (!redeemCode || current.code !== redeemCode) return current;
      const preview = typeof update === "function" ? update(current.preview) : update;
      return current.preview === preview ? current : { ...current, preview };
    });
  }, [redeemCode]);

  return {
    activeView,
    setActiveView,
    orderCenterFilter,
    setOrderCenterFilter,
    redeemCode,
    redeemOpened,
    markRedeemOpened,
    redeemPreview,
    setRedeemPreview,
    clearRedeemCode,
    captureRedeemCode,
    topbarUserMenuOpen,
    setTopbarUserMenuOpen,
    navigatePortalView,
    navigatePortalOrderFilter
  };
}
