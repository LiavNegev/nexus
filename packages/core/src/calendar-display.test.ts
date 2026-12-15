import type { BirthdayFormat } from "./calendar-display";
// The same wording as the message files (calendar.birthdayOf / calendar.birthdayLeading).
const he: BirthdayFormat = (name) => `יום הולדת ל${name}`;
const en: BirthdayFormat = (name, hebrew) => (hebrew ? `Birthday: ${name}` : `${name}'s birthday`);
import { describe, expect, it } from "vitest";
import { displayEventTitle, findRoutineIds, isBirthdayTitle } from "./calendar-display";

describe("displayEventTitle", () => {
  it("leaves ordinary titles alone", () => {
    expect(displayEventTitle("Dentist", he)).toBe("Dentist");
    expect(displayEventTitle("פגישה", en)).toBe("פגישה");
  });
  it("drops the English suffix when the name already says birthday", () => {
    expect(displayEventTitle("יומהולדת לאריטוטו's birthday", he)).toBe("יומהולדת לאריטוטו");
    expect(displayEventTitle("יום הולדת לדנה’s birthday", en)).toBe("יום הולדת לדנה");
    expect(displayEventTitle("Birthday party for Sam's birthday", en)).toBe("Birthday party for Sam");
  });
  it("builds a Hebrew title with ל glued to the name", () => {
    expect(displayEventTitle("דנה's birthday", he)).toBe("יום הולדת לדנה");
    expect(displayEventTitle("Dana's birthday", he)).toBe("יום הולדת לDana");
  });
  it("builds an English title", () => {
    expect(displayEventTitle("דנה's birthday", en)).toBe("Birthday: דנה");
    expect(displayEventTitle("Dana’s birthday", en)).toBe("Dana's birthday");
  });
  it("detects birthdays", () => {
    expect(isBirthdayTitle("Dana's birthday")).toBe(true);
    expect(isBirthdayTitle("Dana")).toBe(false);
  });
});

describe("findRoutineIds", () => {
  // Sunday 6 Dec 2026 to Sunday 13 Dec.
  const range = { from: new Date(2026, 11, 6), to: new Date(2026, 11, 13) };
  const make = (title: string, day: number, over: Record<string, unknown> = {}) => ({
    id: `${title}-${day}`,
    calendarId: "c1",
    title,
    allDay: false,
    recurring: true,
    start: new Date(2026, 11, day, 5),
    ...over,
  });

  it("hides a series on 5+ days of a week", () => {
    const events = [6, 7, 8, 9, 10].map((d) => make("Wake up", d));
    expect(findRoutineIds(events, range).size).toBe(5);
  });
  it("keeps a weekly meeting and one-off events", () => {
    const events = [make("Standup", 7), make("Dinner", 8, { recurring: false })];
    expect(findRoutineIds(events, range).size).toBe(0);
  });
  it("hides a series on most Sun-Thu days even when 5 days are not in one window of a short range", () => {
    const events = [6, 7, 8, 9].map((d) => make("Gym", d)); // 4 of 5 work days = 80%
    expect(findRoutineIds(events, range).size).toBe(4);
  });
  it("never hides all-day events or birthdays", () => {
    const events = [6, 7, 8, 9, 10].flatMap((d) => [make("Holiday", d, { allDay: true }), make("Dana's birthday", d)]);
    expect(findRoutineIds(events, range).size).toBe(0);
  });
  it("does not hide anything in a one-day range", () => {
    const events = [make("Wake up", 7)];
    expect(findRoutineIds(events, { from: new Date(2026, 11, 7), to: new Date(2026, 11, 8) }).size).toBe(0);
  });
  it("finds a 5-day window anywhere in a long range", () => {
    const month = { from: new Date(2026, 11, 1), to: new Date(2026, 11, 31) };
    const events = [3, 4, 5, 6, 7, 20].map((d) => make("Run", d));
    expect(findRoutineIds(events, month).size).toBe(6);
  });
});
