import { describe, expect, it } from "vitest";
import { EVENT_COLORS, eventColor, textOn } from "./event-colors";

describe("eventColor", () => {
  const calendars = new Map([["cal", "#0b8043"]]);

  it("uses the event's own color when it has one", () => {
    expect(eventColor({ colorId: "11", calendarId: "cal" }, calendars)).toBe("#d50000");
  });

  it("falls back to the calendar color, then to a default", () => {
    expect(eventColor({ colorId: null, calendarId: "cal" }, calendars)).toBe("#0b8043");
    expect(eventColor({ colorId: "99", calendarId: "cal" }, calendars)).toBe("#0b8043");
    expect(eventColor({ colorId: null, calendarId: "other" }, calendars)).toBe("#616161");
  });

  it("covers Google's eleven color ids exactly once", () => {
    expect(EVENT_COLORS.map((color) => Number(color.id)).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

describe("textOn", () => {
  it("puts dark text on light colors and white text on dark ones", () => {
    expect(textOn("#f6bf26")).toBe("#1a1a1a"); // banana
    expect(textOn("#ffffff")).toBe("#1a1a1a");
    expect(textOn("#d50000")).toBe("#ffffff"); // tomato
    expect(textOn("#3f51b5")).toBe("#ffffff"); // blueberry
    expect(textOn("#616161")).toBe("#ffffff"); // graphite
  });
});
