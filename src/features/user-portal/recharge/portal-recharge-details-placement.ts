// Order-details overlay placement (Yi 2026-12-25): the panel used
// to always drop downward, so near the bottom of the screen it was
// clipped/overflowed. Decide from the space actually available
// around the trigger row: drop down when the panel fits below,
// flip up when below is too tight and above is roomier. When
// neither side fits the whole panel, take the roomier side and let
// the panel cap its height and scroll internally — it never
// stretches the main dialog either way.

export type PortalRechargeDetailsPlacement = "bottom" | "top";

/** Gap between the trigger row and the floating panel, in px. */
export const PORTAL_RECHARGE_DETAILS_GAP_PX = 8;
/** Breathing room kept between the panel and the viewport edge. */
export const PORTAL_RECHARGE_DETAILS_VIEWPORT_MARGIN_PX = 12;
/**
 * Height guess used before the panel has been measured once (seven
 * fact rows). The component re-measures the real panel height in a
 * layout effect before paint and corrects the placement if needed.
 */
export const PORTAL_RECHARGE_DETAILS_ESTIMATED_HEIGHT_PX = 320;
/** Hard cap from the stylesheet: min(380px, 58dvh). */
export const PORTAL_RECHARGE_DETAILS_MAX_HEIGHT_PX = 380;

export type PortalRechargeDetailsPlacementInput = {
  /** Trigger row top edge, viewport coordinates (getBoundingClientRect). */
  triggerTop: number;
  /** Trigger row bottom edge, viewport coordinates. */
  triggerBottom: number;
  viewportHeight: number;
  /** Panel height needed to show every row without scrolling. */
  panelHeight: number;
  gap?: number;
  viewportMargin?: number;
};

export type PortalRechargeDetailsPlacementResult = {
  placement: PortalRechargeDetailsPlacement;
  /** Space the panel may occupy on the chosen side, in px. */
  availableHeight: number;
};

export function resolvePortalRechargeDetailsPlacement(
  input: PortalRechargeDetailsPlacementInput,
): PortalRechargeDetailsPlacementResult {
  const gap = input.gap ?? PORTAL_RECHARGE_DETAILS_GAP_PX;
  const margin = input.viewportMargin ?? PORTAL_RECHARGE_DETAILS_VIEWPORT_MARGIN_PX;
  const spaceBelow = input.viewportHeight - input.triggerBottom - gap - margin;
  const spaceAbove = input.triggerTop - gap - margin;
  if (spaceBelow >= input.panelHeight) {
    return { placement: "bottom", availableHeight: spaceBelow };
  }
  if (spaceAbove > spaceBelow) {
    return { placement: "top", availableHeight: spaceAbove };
  }
  return { placement: "bottom", availableHeight: spaceBelow };
}
