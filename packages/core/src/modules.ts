/**
 * Module registry. Every area of the panel declares itself here once;
 * navigation, the dashboard and the public API all read from this list.
 * Adding a future module = one entry here + one folder under the web app.
 */

export type ModuleStatus = "active" | "building" | "planned";

export type ModuleIcon = "server" | "shopping-cart" | "calendar" | "wallet" | "utensils" | "store" | "home" | "printer";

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
}

export const modules: readonly PanelModule[] = [
  { id: "server", href: "/server", icon: "server", status: "active" },
  { id: "shopping", href: "/shopping", icon: "shopping-cart", status: "active" },
  { id: "calendar", href: "/calendar", icon: "calendar", status: "active" },
  { id: "finance", href: "/finance", icon: "wallet", status: "active" },
  { id: "nutrition", href: "/nutrition", icon: "utensils", status: "active" },
  { id: "apps", href: "/apps", icon: "store", status: "active" },
  { id: "smartHome", href: "/smart-home", icon: "home", status: "planned" },
  { id: "printer", href: "/printer", icon: "printer", status: "planned" },
];

export function getModule(id: string): PanelModule | undefined {
  return modules.find((m) => m.id === id);
}
