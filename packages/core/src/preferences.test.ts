import { describe, expect, it } from "vitest";
import { DEFAULT_NOTIFICATION_PREFS, NAV_ITEMS, readNavPrefs, readNotificationPrefs, visibleNav, wants } from "./preferences";

describe("bottom bar", () => {
  it("nothing stored is the default bar", () => {
    expect(readNavPrefs(null)).toEqual({ order: [...NAV_ITEMS], hidden: [] });
  });
  it("keeps the user's order, drops unknown items, and settings cannot be hidden", () => {
    const prefs = readNavPrefs({ order: ["nutrition", "home", "gone", "nutrition"], hidden: ["home", "settings", "finance"] });
    expect(prefs.order.slice(0, 2)).toEqual(["nutrition", "shopping"]);
    expect([...prefs.order].sort()).toEqual([...NAV_ITEMS].sort());
    expect(prefs.order.indexOf("nutrition")).toBeLessThan(prefs.order.indexOf("home"));
    expect(prefs.hidden).toEqual(["home", "finance"]);
    expect(visibleNav(prefs, ["home", "nutrition", "finance", "settings"])).toEqual(["nutrition", "settings"]);
  });
});

describe("notification settings", () => {
  it("falls back value by value", () => {
    expect(readNotificationPrefs(undefined)).toEqual(DEFAULT_NOTIFICATION_PREFS);
    const prefs = readNotificationPrefs({ meals: { enabled: true, times: { breakfast: null, lunch: "25:00", dinner: "19:15" } }, calendar: { leadMinutes: 7 } });
    expect(prefs.meals).toEqual({ enabled: true, times: { breakfast: null, lunch: "14:00", dinner: "19:15", snack: null } });
    expect(prefs.calendar.leadMinutes).toBe(15);
  });
  it("the master switch wins", () => {
    const prefs = readNotificationPrefs({ enabled: false, serverDisk: { enabled: true } });
    expect(wants(prefs, "serverDisk")).toBe(false);
  });
});
