import { expect, it } from "vitest";
import { formatMessage } from "./message-format";
import { notificationText, type TextOptions } from "./notification-text";

const he: TextOptions = { locale: "he", timeFormat: "24h", dateFormat: "dmy", timeZone: "Asia/Jerusalem" };
const en: TextOptions = { ...he, locale: "en", timeFormat: "12h", dateFormat: "mdy" };
const createdAt = new Date("2026-12-28T12:15:00Z");
const text = (kind: string, params: Record<string, string | number>, options: TextOptions) => notificationText({ module: "x", kind, params, createdAt }, options).replace(/[\u2068\u2069]/g, "").replace(/\u202f/g, " ");

it("writes an event's time the way the person reads times", () => {
  const params = { title: "Dentist", at: "2026-12-28T12:30:00.000Z", minutes: 15 };
  expect(text("calendar.eventSoon", params, en)).toBe("Dentist starts at 2:30 PM");
  expect(text("calendar.eventSoon", params, he)).toBe("Dentist: מתחיל ב-14:30");
  expect(text("calendar.eventSoon", { ...params, at: "2026-12-29T12:30:00.000Z", minutes: 1440 }, en)).toBe("Dentist starts at 12/29 2:30 PM");
});

it("covers meals, tasks and prints, also without a name", () => {
  expect(text("nutrition.mealReminder", { meal: "lunch" }, en)).toBe("Time to log lunch");
  expect(text("tasks.due", { title: "Pay {rent}", daysBefore: 0 }, en)).toBe("Due today: Pay {rent}");
  expect(text("tasks.due", { title: "Pay", daysBefore: 1 }, he)).toBe("למחר: Pay");
  expect(text("tasks.due", { title: "Pay", daysBefore: 7 }, en)).toBe("Due in 7 days: Pay");
  expect(text("printer.failed", { name: "" }, en)).toBe("Print failed: unnamed print");
  expect(text("some.newKind", {}, en)).toBe("some.newKind");
});

it("formats plurals with # and nested values", () => {
  const message = "{n, plural, =0 {none} one {one {x}} other {# of {x}}}";
  expect([0, 1, 1200].map((n) => formatMessage(message, { n, x: 5 }, "en"))).toEqual(["none", "one 5", "1,200 of 5"]);
});
