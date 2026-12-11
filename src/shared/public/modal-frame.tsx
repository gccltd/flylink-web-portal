import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

type ModalFrameProps = {
  children: ReactNode;
  closeDisabled?: boolean;
  closeLabel?: string;
  footer?: ReactNode;
  onClose: () => void;
  panelClassName?: string;
  subtitle?: ReactNode;
  title: string;
  titleId: string;
};

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])"
].join(",");

// One shared scroll lock for every ModalFrame instance: the first open
// modal locks body scrolling (compensating the disappearing scrollbar so
// the page behind does not jump), the last closed modal restores exactly
// what was there before. Nested or sequential modals never fight over it.
let portalModalLockCount = 0;
let savedBodyOverflow = "";
let savedBodyPaddingRight = "";
let savedDocumentOverflow = "";

function lockPortalModalScroll() {
  if (typeof document === "undefined") return;
  if (portalModalLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    savedBodyPaddingRight = document.body.style.paddingRight;
    savedDocumentOverflow = document.documentElement.style.overflow;
    const scrollbarWidth = document.documentElement.clientWidth > 0
      ? window.innerWidth - document.documentElement.clientWidth
      : 0;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
  }
  portalModalLockCount += 1;
}

function unlockPortalModalScroll() {
  if (typeof document === "undefined" || portalModalLockCount === 0) return;
  portalModalLockCount -= 1;
  if (portalModalLockCount === 0) {
    document.body.style.overflow = savedBodyOverflow;
    document.body.style.paddingRight = savedBodyPaddingRight;
    document.documentElement.style.overflow = savedDocumentOverflow;
  }
}

type PortalContainerSnapshot = {
  className: string;
  theme: string | null;
};

// The portal is rendered into document.body so the fixed backdrop covers
// the full viewport (including the sidebar/topbar) instead of being
// clipped by a transformed or filtered ancestor of the call site. The
// container still carries the portal shell's own classes and theme, so
// every `.portal-v2-shell .modal-backdrop ...` rule keeps matching; the
// container itself is `display: contents` (see shared-components.css),
// so it adds no box, no height and no background of its own.
function snapshotPortalContainer(): PortalContainerSnapshot {
  if (typeof document === "undefined") {
    return { className: "portal-v2-shell portal-modal-root", theme: null };
  }
  const shell = document.querySelector(".portal-v2-shell");
  const classes = shell
    ? Array.from(shell.classList).filter((name) => name !== "portal-modal-root")
    : ["portal-v2-shell"];
  return {
    className: [...classes, "portal-modal-root"].join(" "),
    theme: shell?.getAttribute("data-portal-theme") ?? null,
  };
}

export function ModalFrame({
  children,
  closeDisabled = false,
  closeLabel = "Close",
  footer,
  onClose,
  panelClassName,
  subtitle,
  title,
  titleId
}: ModalFrameProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
  );
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (typeof document === "undefined") return;
    const snapshot = snapshotPortalContainer();
    const container = document.createElement("div");
    container.className = snapshot.className;
    if (snapshot.theme !== null) {
      container.setAttribute("data-portal-theme", snapshot.theme);
    }
    document.body.append(container);
    setPortalContainer(container);
    return () => {
      setPortalContainer(null);
      container.remove();
    };
  }, []);

  useEffect(() => {
    lockPortalModalScroll();
    return () => unlockPortalModalScroll();
  }, []);

  useEffect(() => {
    // The dialog only exists once the portal container is mounted, so
    // focus waits for it. Cleanup restores focus to the exact node
    // captured at mount, even if `restoreFocusRef` has since been
    // reassigned by another component instance.
    if (portalContainer === null) return;
    const restoreFocusTo = restoreFocusRef.current;
    titleRef.current?.focus();
    return () => {
      restoreFocusTo?.focus();
    };
  }, [portalContainer]);

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!closeDisabled) {
        onClose();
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

  if (portalContainer === null) return null;
  return createPortal(
    <div className="modal-backdrop" role="presentation">
      <section
        aria-labelledby={titleId}
        aria-modal="true"
        className={["modal-panel", panelClassName].filter(Boolean).join(" ")}
        onKeyDown={handleKeyDown}
        ref={dialogRef}
        role="dialog"
      >
        <div className="modal-header">
          <div>
            <h3 id={titleId} ref={titleRef} tabIndex={-1}>{title}</h3>
            {subtitle ? <p className="muted">{subtitle}</p> : null}
          </div>
          <button aria-label={closeLabel} className="modal-close-button" type="button" onClick={onClose} disabled={closeDisabled}>
            <X aria-hidden="true" />
          </button>
        </div>
        {children}
        {footer ? <div className="modal-actions">{footer}</div> : null}
      </section>
    </div>,
    portalContainer,
  );
}
