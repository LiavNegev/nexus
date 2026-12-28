import { modules } from "./modules";
import type { NavItem } from "./preferences";

// The bottom bar's rules that depend on who is asking, or on what the settings screen shows.

/** The items this person has: what their side menu shows, plus Settings. */
export function availableNav(isAdmin: boolean): NavItem[] {
  const own = modules.filter((m) => m.status !== "planned" && (m.kind === "shareable" || isAdmin)).map((m) => m.id as NavItem);
  return ["home", ...own, "shared", ...(isAdmin ? (["admin"] as const) : []), "settings"];
}

/**
 * The full order after moving one of the items on screen to another place on screen. Items the
 * person does not have keep their exact place, so they are where they were if they come back.
 */
export function moveNavItem(order: readonly NavItem[], available: readonly NavItem[], item: NavItem, to: number): NavItem[] {
  const shown = order.filter((candidate) => available.includes(candidate));
  const from = shown.indexOf(item);
  if (from < 0) return [...order];
  shown.splice(from, 1);
  shown.splice(Math.max(0, Math.min(to, shown.length)), 0, item);
  let next = 0;
  return order.map((candidate) => (available.includes(candidate) ? shown[next++]! : candidate));
}
