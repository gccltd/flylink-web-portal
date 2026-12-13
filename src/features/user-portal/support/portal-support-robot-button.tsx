import { portalAssetPath } from "../portal-entry";

// Floating robot button (2026-12-12): the support center's entry point
// on every signed-in view, replacing the sidebar 支持中心 nav item.
// Clicking summons the existing global support popup in place (no route
// change, draft/tab state kept by the popup's keep-mounted panel); in
// the legacy non-Cognito build the same click opens the standalone
// support view, exactly like the removed nav item did. The unread dot
// reuses the bell notification aggregation (support replies already
// loaded for the topbar) — no extra request is made for this button.

type Props = {
  locale: "zh" | "en";
  /** Unread support-reply count from the bell aggregation. */
  unreadCount?: number;
  /** True while the support popup is open. */
  active?: boolean;
  onOpen: () => void;
};

export function PortalSupportRobotButton({
  locale,
  unreadCount = 0,
  active = false,
  onOpen,
}: Props) {
  const zh = locale === "zh";
  const label = unreadCount > 0
    ? (zh ? `支持中心，${unreadCount} 条未读回复` : `Support center, ${unreadCount} unread replies`)
    : (zh ? "支持中心" : "Support center");
  return (
    <button
      type="button"
      className="portal-support-robot"
      data-support-robot="true"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={active}
      title={zh ? "支持中心" : "Support center"}
      onClick={onOpen}
    >
      <img
        className="portal-support-robot__img"
        src={portalAssetPath("portal-brand-robot.webp")}
        alt=""
        width="40"
        height="40"
        decoding="async"
      />
      {unreadCount > 0 ? (
        <span
          className="portal-support-robot__dot"
          data-support-robot-unread={unreadCount}
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}
