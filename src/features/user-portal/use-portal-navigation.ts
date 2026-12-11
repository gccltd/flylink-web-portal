import { useCallback, useEffect, useState } from "react";
import {
  readPortalLocation,
  writePortalLocation,
  type PortalLocation
} from "./portal-browser-session";
import type { PortalSession } from "./user-portal-types";

export type PortalView = PortalLocation["view"];
export type PortalOrderFilter = PortalLocation["orderFilter"];

export function usePortalNavigation(session: PortalSession | null) {
  const [activeView, setActiveView] = useState<PortalView>(() => readPortalLocation().view);
  const [orderCenterFilter, setOrderCenterFilter] = useState<PortalOrderFilter>(
    () => readPortalLocation().orderFilter
  );
  const [topbarUserMenuOpen, setTopbarUserMenuOpen] = useState(false);

  useEffect(() => {
    if (session) {
      writePortalLocation({
        view: activeView,
        orderFilter: orderCenterFilter
      });
    }
  }, [activeView, orderCenterFilter, session]);

  const navigatePortalView = useCallback((view: PortalView) => {
    setOrderCenterFilter("all");
    setActiveView(view);
  }, []);

  const navigatePortalOrderFilter = useCallback((filter: PortalOrderFilter) => {
    setOrderCenterFilter(filter);
    setActiveView("orders");
  }, []);

  return {
    activeView,
    setActiveView,
    orderCenterFilter,
    setOrderCenterFilter,
    topbarUserMenuOpen,
    setTopbarUserMenuOpen,
    navigatePortalView,
    navigatePortalOrderFilter
  };
}
