import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export type PortalOrderDropdownOption<T extends string> = {
  value: T;
  label: string;
};

export type PortalOrderDropdownProps<T extends string> = {
  /** Visible field label rendered above/inside the control group. */
  label: string;
  value: T;
  options: readonly PortalOrderDropdownOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
};

/*
 * Custom dropdown for the order-records toolbar (2026-12-13): replaces the
 * native <select> so the trigger and menu match the page-level blue/white
 * design. The menu is portalled to document.body with fixed positioning so
 * table/toolbar overflow can never clip it; it flips above the trigger when
 * there is not enough room below. Only one instance is open at a time
 * (opening one broadcasts an event the others listen for), and it supports
 * outside-click close, Escape, and ArrowUp/ArrowDown + Enter selection.
 */
const OPEN_EVENT = "portal-order-dropdown-open";
const OPTION_HEIGHT = 40;
const MENU_PADDING = 12;
const MENU_MAX_HEIGHT = 288;
const MENU_GAP = 6;

type MenuPosition = {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  placement: "below" | "above";
};

export function PortalOrderDropdown<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  className
}: PortalOrderDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const instanceId = useId();
  const menuId = `${instanceId}-listbox`;
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  );
  const selected = options[selectedIndex];

  const close = useCallback((refocus = false) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuHeight = Math.min(
      MENU_MAX_HEIGHT,
      options.length * OPTION_HEIGHT + MENU_PADDING
    );
    const spaceBelow = window.innerHeight - rect.bottom - MENU_GAP;
    const spaceAbove = rect.top - MENU_GAP;
    const placement = spaceBelow >= menuHeight || spaceBelow >= spaceAbove
      ? "below"
      : "above";
    setPosition({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
      width: rect.width,
      placement,
      ...(placement === "below"
        ? { top: rect.bottom + MENU_GAP }
        : { bottom: window.innerHeight - rect.top + MENU_GAP })
    });
  }, [options.length]);

  const openMenu = useCallback((initialIndex: number) => {
    if (disabled) return;
    window.dispatchEvent(
      new CustomEvent(OPEN_EVENT, { detail: instanceId })
    );
    setActiveIndex(initialIndex);
    updatePosition();
    setOpen(true);
  }, [disabled, instanceId, updatePosition]);

  // Only one dropdown open at a time.
  useEffect(() => {
    const onOtherOpen = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== instanceId) {
        setOpen(false);
      }
    };
    window.addEventListener(OPEN_EVENT, onOtherOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOtherOpen);
  }, [instanceId]);

  // Outside click / Escape close; scroll and resize keep the menu anchored.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target)
        || menuRef.current?.contains(target)
      ) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      }
    };
    const onReposition = () => updatePosition();
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [close, open, updatePosition]);

  // Keep the active option visible inside the scrolling menu.
  useLayoutEffect(() => {
    if (!open) return;
    const active = menuRef.current
      ?.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`);
    if (active && typeof active.scrollIntoView === "function") {
      active.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, open]);

  const select = useCallback((index: number) => {
    const option = options[index];
    if (!option) return;
    close(true);
    if (option.value !== value) onChange(option.value);
  }, [close, onChange, options, value]);

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        openMenu(selectedIndex);
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => Math.min(options.length - 1, current + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => Math.max(0, current - 1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      select(activeIndex);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(options.length - 1);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div
      className={`portal-order-dropdown${className ? ` ${className}` : ""}`}
      data-open={open ? "true" : "false"}
    >
      <span className="portal-order-dropdown__label" id={`${instanceId}-label`}>
        {label}
      </span>
      <button
        ref={triggerRef}
        type="button"
        className="portal-order-dropdown__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-labelledby={`${instanceId}-label ${instanceId}-value`}
        data-value={value}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu(selectedIndex))}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="portal-order-dropdown__value" id={`${instanceId}-value`}>
          {selected?.label ?? ""}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="portal-order-dropdown__chevron"
        />
      </button>
      {open && position
        ? createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="listbox"
            aria-labelledby={`${instanceId}-label`}
            aria-activedescendant={`${instanceId}-option-${activeIndex}`}
            className="portal-order-dropdown__menu"
            data-placement={position.placement}
            style={{
              left: position.left,
              width: position.width,
              top: position.top,
              bottom: position.bottom
            }}
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;
              const isActive = index === activeIndex;
              return (
                <button
                  key={option.value}
                  id={`${instanceId}-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-option-index={index}
                  data-active={isActive ? "true" : "false"}
                  data-selected={isSelected ? "true" : "false"}
                  className="portal-order-dropdown__option"
                  tabIndex={-1}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => select(index)}
                >
                  <span className="portal-order-dropdown__option-label">
                    {option.label}
                  </span>
                  {isSelected ? (
                    <Check
                      aria-hidden="true"
                      className="portal-order-dropdown__check"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>,
          document.body
        )
        : null}
    </div>
  );
}
