// Message notification center, server-backed (2026-12-28). The bell
// reads the backend notification feed (Worker /v1/me/notifications via
// the relay/BFF surface); read state lives on the server, so the same
// account sees the same unread state on web, desktop and Android.
// This replaces the 2026-12-12 frontend aggregation (support tickets +
// paid orders + wallet credits with per-browser localStorage read
// state), which is removed entirely — there is no local fallback list,
// so a failed read can never resurrect already-read items as unread.
//
// Frozen backend contract (platform=web returns the windows + macos
// version entries so the web bell can offer the desktop download):
//   GET  /v1/me/notifications?limit=&cursor=&platform=web&appVersion=
//        -> { notifications: PortalNotification[], nextCursor, unreadCount }
//   GET  /v1/me/notifications/unread-count?platform=web -> { unreadCount }
//   POST /v1/me/notifications/:id/read  -> { ok: true, unreadCount }
//   POST /v1/me/notifications/read-all  -> { ok: true, unreadCount }

export type PortalNotification = {
  id: string;
  /** Backend kind, e.g. support / order / wallet / version / announcement. */
  kind: string;
  titleZh: string;
  titleEn: string;
  bodyZh: string;
  bodyEn: string;
  /** Backend action, e.g. support / order / wallet / download / url / none. */
  actionType: string | null;
  /** Action target reference (ticket id, order ref, platform, …). */
  actionRef: string | null;
  actionUrl: string | null;
  appVersion: string | null;
  versionCode: number | null;
  downloadUrl: string | null;
  createdAtMs: number;
  read: boolean;
};

export type PortalNotificationPage = {
  notifications: PortalNotification[];
  nextCursor: string | null;
  unreadCount: number;
};

export const PORTAL_NOTIFICATION_LIMIT = 20;

/** Official download area, used when no platform-matched installer
 *  address is available for a version entry. */
export const PORTAL_OFFICIAL_DOWNLOAD_URL = "https://flinkvpn.com/install";

export type PortalNotificationDevicePlatform = "windows" | "macos" | null;

/** Visiting-device platform for choosing the Windows MSI vs Mac DMG
 *  download. Anything else (Linux, mobile, unknown) is null and the
 *  version button falls back to the official download area. */
export function detectNotificationDevicePlatform(
  userAgent: string | undefined | null,
): PortalNotificationDevicePlatform {
  if (!userAgent) return null;
  if (/Windows NT|Win64|Win32/iu.test(userAgent)) return "windows";
  // iPhone/iPad user agents also contain "Mac OS X"; only a real
  // Macintosh desktop counts as macOS here.
  if (/Macintosh/iu.test(userAgent)) return "macos";
  return null;
}

const VERSION_KIND = /version|update|release|upgrade/iu;

/** A version/update entry: renders the blue outline download pill.
 *  Backend shape: actionType "download_update", actionRef
 *  "windows:0.2.12" / "macos:0.2.12". */
export function isVersionNotification(item: PortalNotification): boolean {
  return VERSION_KIND.test(item.kind)
    || (item.actionType ?? "").toLowerCase().startsWith("download")
    || Boolean(item.downloadUrl)
    || Boolean(item.appVersion);
}

/** Which desktop platform a version entry's installer targets, from
 *  the action reference or the installer file extension. */
export function notificationEntryPlatform(
  item: PortalNotification,
): PortalNotificationDevicePlatform {
  // Backend actionRef is "windows:0.2.12" (platform:version); a bare
  // platform name is accepted too.
  const ref = (item.actionRef ?? "").toLowerCase().split(":")[0];
  if (ref === "windows" || ref === "win") return "windows";
  if (ref === "macos" || ref === "mac" || ref === "darwin") return "macos";
  const url = (item.downloadUrl ?? "").toLowerCase().split(/[?#]/u)[0];
  if (/\.(msi|exe)$/u.test(url)) return "windows";
  if (/\.dmg$/u.test(url)) return "macos";
  return null;
}

// Frontend mirror of the backend URL allowlists: even though the
// backend only emits allowlisted addresses, a download/action target
// outside them never becomes a link here.
const OWN_HOSTS = ["flinkvpn.com", "gccwebos.com"];

function isOwnHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return OWN_HOSTS.some((own) => host === own || host.endsWith(`.${own}`));
}

function parseHttpsUrl(value: string | null | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** Installer address: the desktop GitHub release area or an own
 *  domain. Anything else is not a download target. */
function safeDownloadUrl(value: string | null | undefined): string | null {
  const url = parseHttpsUrl(value);
  if (!url) return null;
  if (url.hostname.toLowerCase() === "github.com"
      && url.pathname.startsWith("/gccltd/flylink-desktop/releases/download/")) {
    return url.toString();
  }
  return isOwnHost(url.hostname) ? url.toString() : null;
}

/** Action address: an own-domain https URL or a single-slash
 *  relative path (never protocol-relative "//host"). Browsers strip
 *  tabs/newlines inside URLs, so "/\t/evil.example" would parse as
 *  protocol-relative off-site: any whitespace/control character
 *  anywhere rejects, and the relative form must still resolve
 *  same-origin against a dummy base. */
function safeActionUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f\\]/u.test(value)) return null;
  if (value.startsWith("/")) {
    if (value.startsWith("//")) return null;
    try {
      const resolved = new URL(value, "https://flinkvpn.com");
      return resolved.origin === "https://flinkvpn.com" ? value : null;
    } catch {
      return null;
    }
  }
  const url = parseHttpsUrl(value);
  return url && isOwnHost(url.hostname) ? url.toString() : null;
}

/**
 * Download address for a version entry on this device. The backend
 * downloadUrl is already allowlisted server-side and is preferred;
 * platform=web returns both the windows and macos entries, so when
 * this entry targets the other desktop platform the sibling entry
 * for the visiting device wins. Unknown device platform, or no
 * usable downloadUrl for it, falls back to the official download
 * area instead of guessing an installer.
 */
export function resolveNotificationDownloadHref(
  item: PortalNotification,
  notifications: readonly PortalNotification[],
  devicePlatform: PortalNotificationDevicePlatform,
): string {
  if (!devicePlatform) return PORTAL_OFFICIAL_DOWNLOAD_URL;
  const ownPlatform = notificationEntryPlatform(item);
  if (ownPlatform === null || ownPlatform === devicePlatform) {
    return safeDownloadUrl(item.downloadUrl) ?? PORTAL_OFFICIAL_DOWNLOAD_URL;
  }
  // Borrow the sibling entry's installer only for the same app
  // version — never send this device an older/newer build than the
  // entry announces.
  const sibling = notifications.find((candidate) =>
    candidate.id !== item.id
    && isVersionNotification(candidate)
    && Boolean(item.appVersion)
    && candidate.appVersion === item.appVersion
    && notificationEntryPlatform(candidate) === devicePlatform
    && safeDownloadUrl(candidate.downloadUrl));
  return sibling
    ? safeDownloadUrl(sibling.downloadUrl)!
    : PORTAL_OFFICIAL_DOWNLOAD_URL;
}

export type PortalNotificationTarget =
  | { type: "support"; ticketId: string | null }
  | { type: "orders" }
  | { type: "wallet" }
  | { type: "external"; url: string }
  | { type: "none" };

const SUPPORT_TICKET_ID = /^supt_[a-z0-9]+_[a-z0-9]{6}$/u;

/** Where clicking a (non-version) entry goes. Version entries are
 *  handled by their download pill and never navigate the portal. */
export function notificationTarget(item: PortalNotification): PortalNotificationTarget {
  const kind = item.kind.toLowerCase();
  const action = (item.actionType ?? "").toLowerCase();
  if (isVersionNotification(item)) return { type: "none" };
  if (kind.includes("support") || kind.includes("ticket")
      || action === "support" || action === "ticket"
      || (item.actionRef !== null && SUPPORT_TICKET_ID.test(item.actionRef))) {
    return {
      type: "support",
      ticketId: item.actionRef !== null && SUPPORT_TICKET_ID.test(item.actionRef)
        ? item.actionRef
        : null,
    };
  }
  if (kind.includes("wallet") || action === "wallet") return { type: "wallet" };
  if (kind.includes("order") || kind.includes("recharge") || kind.includes("payment")
      || action === "order" || action === "orders") {
    return { type: "orders" };
  }
  const url = safeActionUrl(item.actionUrl);
  if ((action === "url" || action === "link" || action === "external") && url) {
    return { type: "external", url };
  }
  // Announcements and anything unrecognized: mark read in place.
  return { type: "none" };
}

export function notificationTitle(item: PortalNotification, zh: boolean): string {
  return (zh ? item.titleZh : item.titleEn) || item.titleZh || item.titleEn;
}

export function notificationBody(item: PortalNotification, zh: boolean): string {
  return (zh ? item.bodyZh : item.bodyEn) || item.bodyZh || item.bodyEn;
}
