import { useEffect, useRef } from "react";
import { LifeBuoy, X } from "lucide-react";
import {
  PortalSupportPanel,
  type PortalSupportNavigateView,
  type PortalSupportPrefill,
} from "./portal-support-panel";
import type { PortalSupportClient } from "./support-client";
import type { SupportOrderClients } from "./support-order-types";

// Global support center popup (2026-12-12): summoned from the sidebar,
// topbar, guide center, order details and notifications on ANY portal
// view. It expands downward from the top of the viewport over a fading
// backdrop; opening/closing never navigates, never refreshes and never
// touches the underlying page's scroll or form state. The panel mounts
// once on first open and stays mounted (hidden) afterwards, so the
// ticket draft, list cache and detail state survive close/reopen;
// submitting or explicitly clearing the draft is what resets it.

type Props = {
  locale: "zh" | "en";
  open: boolean;
  onClose: () => void;
  supportClient?: PortalSupportClient | null;
  sessionRef?: string | null;
  sessionGeneration?: number;
  onSessionInvalid?: () => void;
  contactEmail?: string | null;
  orderClients?: SupportOrderClients;
  prefill?: PortalSupportPrefill | null;
  /** Navigate + close (FAQ links leave the popup for the real view). */
  onNavigate?: (view: PortalSupportNavigateView) => void;
};

export function PortalSupportPopup({
  locale,
  open,
  onClose,
  supportClient = null,
  sessionRef = null,
  sessionGeneration,
  onSessionInvalid,
  contactEmail = null,
  orderClients,
  prefill = null,
  onNavigate,
}: Props) {
  const zh = locale === "zh";
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      restoreFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  return (
    <div
      className="portal-support-popup-root"
      data-open={open || undefined}
      hidden={!open}
      aria-hidden={!open || undefined}
    >
      <button
        type="button"
        className="portal-support-popup__backdrop"
        aria-label={zh ? "关闭支持中心" : "Close support center"}
        tabIndex={-1}
        onClick={onClose}
      />
      <div
        className="portal-support-popup"
        role="dialog"
        aria-modal="true"
        aria-label={zh ? "支持中心" : "Support center"}
      >
        <div className="portal-support-popup__bar">
          <h2 className="portal-support-popup__title">
            <LifeBuoy aria-hidden="true" />
            {zh ? "支持中心" : "Support center"}
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="portal-support-popup__close"
            aria-label={zh ? "关闭支持中心" : "Close support center"}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="portal-support-popup__body">
          <PortalSupportPanel
            locale={locale}
            variant="popup"
            supportClient={supportClient}
            sessionRef={sessionRef}
            sessionGeneration={sessionGeneration}
            onSessionInvalid={onSessionInvalid}
            contactEmail={contactEmail}
            orderClients={orderClients}
            prefill={prefill}
            onNavigate={onNavigate
              ? (view) => { onClose(); onNavigate(view); }
              : undefined}
          />
        </div>
      </div>
    </div>
  );
}
