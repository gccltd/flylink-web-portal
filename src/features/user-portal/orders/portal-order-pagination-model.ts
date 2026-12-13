export const PORTAL_ORDER_PAGE_SIZES = [10, 20, 50, 100] as const;
export type PortalOrderPageSize = (typeof PORTAL_ORDER_PAGE_SIZES)[number];

export function isPortalOrderPageSize(
  value: unknown
): value is PortalOrderPageSize {
  return (PORTAL_ORDER_PAGE_SIZES as readonly unknown[]).includes(value);
}

/*
 * Page-size preference persistence (2026-12-13). There is no server-side
 * preference endpoint for the portal, so the choice is kept in
 * localStorage, namespaced per account (sessionRef) so two accounts on the
 * same browser never inherit each other's page size. The sessionRef is an
 * opaque reference, never a credential; only the chosen size is stored.
 */
const PAGE_SIZE_STORAGE_PREFIX = "flylink:order-records:page-size:";

export function readStoredOrderPageSize(
  accountKey: string | null
): PortalOrderPageSize {
  if (!accountKey) return 10;
  try {
    const raw = window.localStorage.getItem(
      `${PAGE_SIZE_STORAGE_PREFIX}${accountKey}`
    );
    const parsed = raw === null ? Number.NaN : Number(raw);
    return isPortalOrderPageSize(parsed) ? parsed : 10;
  } catch {
    return 10;
  }
}

export function storeOrderPageSize(
  accountKey: string | null,
  pageSize: PortalOrderPageSize
) {
  if (!accountKey) return;
  try {
    window.localStorage.setItem(
      `${PAGE_SIZE_STORAGE_PREFIX}${accountKey}`,
      String(pageSize)
    );
  } catch {
    // Storage may be unavailable (private mode); the in-memory choice
    // still applies for this visit.
  }
}

/*
 * Compact page-number window: first page, last loaded page, the current
 * page and its neighbours, with ellipses for the gaps. The last page here
 * is the last *loaded* page — the backends expose cursor batches without a
 * total count, so this bar never claims a server-side total or final page.
 */
export function portalOrderPageWindow(
  currentPage: number,
  pageCount: number
): Array<number | "ellipsis"> {
  if (pageCount <= 7) {
    return Array.from({ length: pageCount }, (_, index) => index + 1);
  }
  const pages = new Set<number>([
    1,
    pageCount,
    currentPage - 1,
    currentPage,
    currentPage + 1
  ]);
  const sorted = [...pages]
    .filter((page) => page >= 1 && page <= pageCount)
    .sort((left, right) => left - right);
  const windowPages: Array<number | "ellipsis"> = [];
  let previous = 0;
  for (const page of sorted) {
    if (previous > 0 && page - previous > 1) windowPages.push("ellipsis");
    windowPages.push(page);
    previous = page;
  }
  return windowPages;
}
