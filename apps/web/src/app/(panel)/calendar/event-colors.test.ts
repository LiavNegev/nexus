import { describe, expect, it } from "vitest";
import { EVENT_COLORS, eventColor, eventColorId, nearestColorId } from "./event-colors";

describe("eventColor", () => {
  const calendars = new Map([["cal", "#0b8043"]]);

  it("draws the event's own colorId with the Nexus token", () => {
    expect(eventColor({ colorId: "11", calendarId: "cal" }, calendars)).toBe("var(--event-11)");
  });

  it("falls back to the calendar color (matched), then to graphite", () => {
    expect(eventColorId({ colorId: null, calendarId: "cal" }, calendars)).toBe("10");
    expect(eventColorId({ colorId: "99", calendarId: "cal" }, calendars)).toBe("10");
    expect(eventColorId({ colorId: null, calendarId: "other" }, calendars)).toBe("8");
  });

  it("covers Google's eleven color ids exactly once", () => {
    expect(EVENT_COLORS.map((color) => Number(color.id)).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

describe("nearestColorId", () => {
  it("maps each of Google's own event colors to itself", () => {
    for (const color of EVENT_COLORS) expect(nearestColorId(color.google), color.key).toBe(color.id);
  });

  it("maps Google calendar colors by hue, and grays to graphite", () => {
    expect(nearestColorId("#9fe1e7")).toBe("7"); // pale cyan -> peacock
    expect(nearestColorId("#fad165")).toBe("5"); // yellow -> banana
    expect(nearestColorId("#cd74e6")).toBe("3"); // purple -> grape
    expect(nearestColorId("#c2c2c2")).toBe("8");
    expect(nearestColorId("not a color")).toBe("8");
  });
});
