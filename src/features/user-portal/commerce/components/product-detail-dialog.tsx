import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef
} from "react";
import { createPortal } from "react-dom";
import { portalCoinTypeListLabel } from "../../portal-commerce-presentation";
import type { PortalCoinOffer } from "../api-contract";

type CommerceLocale = "zh" | "en";

type CoinsDialogFrameProps = {
  busy?: boolean;
  children: ReactNode;
  closeDisabled?: boolean;
  closeLabel: string;
  escapeCloseEnabled: boolean;
  footer?: ReactNode;
  onRequestClose: () => void;
  onRestoreFocus?: () => void;
  panelClassName: string;
  /** Portal theme layer. Defaults to "light"; callers pass their page theme. */
  theme?: "light" | "dark";
  /** Extra class carried onto the portal theme layer (e.g. z-index bumps). */
  themeClassName?: string;
  title: string;
};

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])"
].join(",");

export function CoinsDialogFrame({
  busy = false,
  children,
  closeDisabled = false,
  closeLabel,
  escapeCloseEnabled,
  footer,
  onRequestClose,
  onRestoreFocus,
  panelClassName,
  theme = "light",
  themeClassName,
  title
}: CoinsDialogFrameProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const restoreFocusRef = useRef(onRestoreFocus);
  restoreFocusRef.current = onRestoreFocus;

  useEffect(() => {
    titleRef.current?.focus();
    return () => {
      restoreFocusRef.current?.();
    };
  }, []);

  // The dialog theme wrapper is already fixed to the viewport, but the
  // page behind it stays scrollable without a lock. Lock body scroll while
  // any Coins dialog is mounted and restore the previous value on unmount.
  // Only one Coins dialog is mounted at a time, so no nesting count is
  // needed. Hiding the scrollbar would otherwise shift the page sideways,
  // so the scrollbar width is compensated with padding while locked.
  useEffect(() => {
    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousPaddingRight = body.style.paddingRight;
    const scrollbarWidth = document.documentElement.clientWidth > 0
      ? window.innerWidth - document.documentElement.clientWidth
      : 0;
    body.style.overflow = "hidden";
    if (scrollbarWidth > 0 && previousOverflow !== "hidden") {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }
    return () => {
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPaddingRight;
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (escapeCloseEnabled) {
        onRequestClose();
      }
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []
    );
    if (focusable.length === 0) {
      event.preventDefault();
      titleRef.current?.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (
      event.shiftKey
      && (
        document.activeElement === first
        || document.activeElement === titleRef.current
      )
    ) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // Global Modal Portal: the backdrop mounts as a direct child of
  // document.body, so no ancestor transform, filter, or overflow clipping
  // can pull it off-center or leave the navigation uncovered. The theme
  // layer travels with the portal, so dialog CSS variables still apply.
  // Call-site .portal-coins-dialog-theme wrappers are removed now that the
  // frame owns the theme layer, except the data-pack feedback wrapper,
  // which also stops key propagation for a nested dialog.
  return createPortal(
    <div
      className={`portal-coins-dialog-theme${themeClassName ? ` ${themeClassName}` : ""}`}
      data-portal-theme={theme}
    >
      <div className="portal-coins-dialog-backdrop" role="presentation">
        <section
          aria-busy={busy || undefined}
          aria-labelledby={titleId}
          aria-modal="true"
          className={`portal-coins-dialog ${panelClassName}`}
          onKeyDown={handleKeyDown}
          ref={dialogRef}
          role="dialog"
        >
          <header className="portal-coins-dialog__header">
            <h2 id={titleId} ref={titleRef} tabIndex={-1}>{title}</h2>
            <button
              aria-label={closeLabel}
              className="portal-coins-dialog__close"
              disabled={closeDisabled}
              type="button"
              onClick={onRequestClose}
            >
              <span aria-hidden="true">×</span>
            </button>
          </header>
          <div className="portal-coins-dialog__body">{children}</div>
          {footer ? (
            <footer className="portal-coins-dialog__actions">{footer}</footer>
          ) : null}
        </section>
      </div>
    </div>,
    document.body
  );
}

export type ProductDetailDialogProps = {
  locale: CommerceLocale;
  offer: PortalCoinOffer;
  onPreview: () => void;
  onRequestClose: () => void;
  onRestoreFocus?: () => void;
  theme?: "light" | "dark";
};

function deliveryText(offer: PortalCoinOffer, locale: CommerceLocale) {
  if (offer.delivery.kind === "subscription_plan") {
    return locale === "zh"
      ? `每月 ${offer.delivery.monthlyTrafficGb} GB · ${offer.delivery.durationDays} 天`
      : `${offer.delivery.monthlyTrafficGb} GB monthly · ${offer.delivery.durationDays} days`;
  }
  return locale === "zh"
    ? `${offer.delivery.trafficGb} GB · 永不过期`
    : `${offer.delivery.trafficGb} GB · never expires`;
}

export function ProductDetailDialog({
  locale,
  offer,
  onPreview,
  onRequestClose,
  onRestoreFocus,
  theme
}: ProductDetailDialogProps) {
  const localized = locale === "zh" ? offer.title.zh : offer.title.en;
  const summary = locale === "zh" ? offer.summary.zh : offer.summary.en;
  const notices = locale === "zh"
    ? offer.importantNotices.zh
    : offer.importantNotices.en;

  return (
    <CoinsDialogFrame
      closeLabel={locale === "zh" ? "关闭" : "Close"}
      escapeCloseEnabled
      onRequestClose={onRequestClose}
      onRestoreFocus={onRestoreFocus}
      panelClassName="portal-coins-product-detail-dialog"
      theme={theme}
      title={localized}
      footer={(
        <button
          className="portal-coins-dialog__primary"
          type="button"
          onClick={onPreview}
        >
          {locale === "zh" ? "预览 Coins 结算" : "Preview Coins checkout"}
        </button>
      )}
    >
      <p>{summary}</p>
      <dl>
        <div className="portal-coins-product-detail__price">
          <dt>{locale === "zh" ? "目录价格" : "Catalog price"}</dt>
          <dd>{offer.baseCoinUnits} Coins</dd>
        </div>
        <div>
          <dt>{locale === "zh" ? "交付" : "Delivery"}</dt>
          <dd>{deliveryText(offer, locale)}</dd>
        </div>
        <div>
          <dt>{locale === "zh" ? "可用 Coins" : "Accepted Coins"}</dt>
          <dd>{portalCoinTypeListLabel(offer.acceptedCoinTypes, locale)}</dd>
        </div>
      </dl>
      <p>{locale === "zh"
        ? "最终以结算报价为准"
        : "Final price is shown at checkout"}</p>
      {notices.length > 0 ? <ul>
        {notices.map((notice) => <li key={notice}>{notice}</li>)}
      </ul> : null}
    </CoinsDialogFrame>
  );
}
