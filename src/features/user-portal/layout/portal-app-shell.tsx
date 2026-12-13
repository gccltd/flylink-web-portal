import type { ReactNode } from "react";
import { isPortalWebPath } from "../portal-entry";

type PortalAppShellProps = {
  children: ReactNode;
  mainClassName?: string;
  sidebar: ReactNode;
  theme: "light" | "dark";
  /** Right-side AI support drawer (push layout on desktop). */
  drawer?: ReactNode;
  drawerOpen?: boolean;
};

export function PortalAppShell({
  children,
  mainClassName,
  sidebar,
  theme,
  drawer,
  drawerOpen = false
}: PortalAppShellProps) {
  return (
    <div
      className={["portal-use-shell", "portal-v2-shell", isPortalWebPath() && "portal-v2-shell--web", mainClassName === "portal-v2-main-payment" && "portal-v2-shell-payment", drawerOpen && "portal-v2-shell--drawer-open"].filter(Boolean).join(" ")}
      data-portal-theme={theme}
      data-support-drawer-open={drawerOpen || undefined}
    >
      {sidebar}
      <main className={["portal-use-main portal-v2-main", mainClassName].filter(Boolean).join(" ")}>
        {children}
      </main>
      {drawer}
    </div>
  );
}
