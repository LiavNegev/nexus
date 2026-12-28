import { expect, it } from "vitest";
import { availableNav, moveNavItem } from "./nav";
import { NAV_ITEMS, readNavPrefs, visibleNav } from "./preferences";

it("the default bar is the old one with Settings at the end", () => {
  const bar = (isAdmin: boolean) => visibleNav(readNavPrefs(null), availableNav(isAdmin));
  expect(bar(true)).toEqual(["home", "calendar", "tasks", "finance", "nutrition", "shopping", "server", "apps", "smartHome", "printer", "shared", "admin", "settings"]);
  expect(bar(false)).toEqual(["home", "calendar", "tasks", "finance", "nutrition", "shopping", "smartHome", "printer", "shared", "settings"]);
});

it("moves among the items on screen and leaves the others in place", () => {
  const member = availableNav(false);
  const moved = moveNavItem(NAV_ITEMS, member, "settings", 0);
  expect(moved.filter((item) => member.includes(item)).slice(0, 2)).toEqual(["settings", "home"]);
  expect(moved.indexOf("server")).toBe(NAV_ITEMS.indexOf("server"));
  expect([...moved].sort()).toEqual([...NAV_ITEMS].sort());
  expect(moveNavItem(NAV_ITEMS, member, "home", 99).at(-1)).toBe("home");
  expect(moveNavItem(NAV_ITEMS, member, "server", 0)).toEqual(NAV_ITEMS);
});
