/**
 * Module registry. Every area of the panel declares itself here once;
 * navigation, the dashboard and the public API all read from this list.
 * Adding a future module = one entry here + one folder under the web app.
 */

export type ModuleStatus = "active" | "building" | "planned";

export type ModuleIcon = "server" | "shopping-cart" | "calendar" | "wallet" | "utensils" | "store" | "home" | "printer" | "check-square";

export interface PanelModule {
  /** Stable id; also the translation key under `modules.<id>`. */
  id: string;
  href: string;
  icon: ModuleIcon;
  /**
   * active   - usable
   * building - on the current roadmap, page exists but is not functional yet
   * planned  - skeleton only, for a future project
   */
  status: ModuleStatus;
  /** shareable = every user has an instance of it (some are private, see SHAREABLE_MODULES in authz.ts); system = host-level, admin only. */
  kind: "shareable" | "system";
}

export const modules: readonly PanelModule[] = [
  { id: "server", href: "/server", icon: "server", status: "active", kind: "system" },
  { id: "shopping", href: "/shopping", icon: "shopping-cart", status: "active", kind: "shareable" },
  { id: "calendar", href: "/calendar", icon: "calendar", status: "active", kind: "shareable" },
  { id: "tasks", href: "/tasks", icon: "check-square", status: "active", kind: "shareable" },
  { id: "finance", href: "/finance", icon: "wallet", status: "active", kind: "shareable" },
  { id: "nutrition", href: "/nutrition", icon: "utensils", status: "active", kind: "shareable" },
  { id: "apps", href: "/apps", icon: "store", status: "active", kind: "system" },
  { id: "smartHome", href: "/smart-home", icon: "home", status: "active", kind: "shareable" },
  { id: "printer", href: "/printer", icon: "printer", status: "active", kind: "shareable" },
];

export function getModule(id: string): PanelModule | undefined {
  return modules.find((m) => m.id === id);
}
