import { ChevronLeft, ChevronRight } from "lucide-react";
import { PortalOrderDropdown } from "./portal-order-dropdown";
import {
  PORTAL_ORDER_PAGE_SIZES,
  isPortalOrderPageSize,
  portalOrderPageWindow,
  type PortalOrderPageSize
} from "./portal-order-pagination-model";

export type PortalOrderPaginationProps = {
  locale: "zh" | "en";
  /** Records currently loaded (and matching the active filters). */
  loadedCount: number;
  /** 1-based page currently shown. */
  page: number;
  pageSize: PortalOrderPageSize;
  /** True when a backend cursor says more records exist server-side. */
  hasMoreOnServer: boolean;
  /** True while the next server batch is being fetched. */
  loadingMore: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: PortalOrderPageSize) => void;
  /** Fetch the next cursor batch from the server (next-page overflow). */
  onLoadMore: () => void;
};

function copy(locale: "zh" | "en", zh: string, en: string) {
  return locale === "zh" ? zh : en;
}

export function PortalOrderPagination({
  locale,
  loadedCount,
  page,
  pageSize,
  hasMoreOnServer,
  loadingMore,
  onPageChange,
  onPageSizeChange,
  onLoadMore
}: PortalOrderPaginationProps) {
  const pageCount = Math.max(1, Math.ceil(loadedCount / pageSize));
  const currentPage = Math.min(Math.max(1, page), pageCount);
  const rangeStart = loadedCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd = Math.min(loadedCount, currentPage * pageSize);
  const onLastLoadedPage = currentPage >= pageCount;
  const nextDisabled = loadingMore || (onLastLoadedPage && !hasMoreOnServer);

  const goNext = () => {
    if (loadingMore) return;
    if (!onLastLoadedPage) {
      onPageChange(currentPage + 1);
      return;
    }
    if (hasMoreOnServer) onLoadMore();
  };

  return (
    <nav
      className="portal-order-pagination"
      aria-label={copy(locale, "订单记录分页", "Order records pagination")}
    >
      <p className="portal-order-pagination__summary">
        {copy(
          locale,
          `已加载 ${loadedCount} 条记录 | 当前显示 ${rangeStart}–${rangeEnd} 条`,
          `${loadedCount} records loaded | Showing ${rangeStart}–${rangeEnd}`
        )}
        {hasMoreOnServer
          ? copy(
            locale,
            "（服务端还有更多，下一页继续加载）",
            " (more on the server — Next loads the next batch)"
          )
          : null}
      </p>
      <div className="portal-order-pagination__controls">
        <PortalOrderDropdown
          label={copy(locale, "每页", "Per page")}
          className="portal-order-pagination__page-size"
          value={String(pageSize)}
          options={PORTAL_ORDER_PAGE_SIZES.map((size) => ({
            value: String(size),
            label: copy(locale, `${size} 条`, `${size}`)
          }))}
          onChange={(value) => {
            const parsed = Number(value);
            if (isPortalOrderPageSize(parsed)) onPageSizeChange(parsed);
          }}
        />
        <button
          type="button"
          className="portal-order-pagination__button"
          disabled={currentPage <= 1 || loadingMore}
          aria-label={copy(locale, "上一页", "Previous page")}
          onClick={() => onPageChange(currentPage - 1)}
        >
          <ChevronLeft aria-hidden="true" />
          <span>{copy(locale, "上一页", "Prev")}</span>
        </button>
        <div className="portal-order-pagination__pages">
          {portalOrderPageWindow(currentPage, pageCount).map((entry, index) =>
            entry === "ellipsis" ? (
              <span
                key={`ellipsis-${index}`}
                className="portal-order-pagination__ellipsis"
                aria-hidden="true"
              >
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                className="portal-order-pagination__page"
                data-current={entry === currentPage ? "true" : "false"}
                aria-current={entry === currentPage ? "page" : undefined}
                aria-label={copy(locale, `第 ${entry} 页`, `Page ${entry}`)}
                disabled={loadingMore}
                onClick={() => onPageChange(entry)}
              >
                {entry}
              </button>
            )
          )}
        </div>
        <button
          type="button"
          className="portal-order-pagination__button"
          disabled={nextDisabled}
          aria-busy={loadingMore || undefined}
          aria-label={copy(locale, "下一页", "Next page")}
          onClick={goNext}
        >
          <span>
            {loadingMore
              ? copy(locale, "加载中…", "Loading…")
              : copy(locale, "下一页", "Next")}
          </span>
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
