import { describe, expect, it } from "vitest";
import { DEFAULT_NOTIFICATION_PREFS, readNotificationPrefs, type NotificationPrefs } from "./preferences";
import { CATCH_UP_MS, dueReminders, taskMoments, wallTime, type Period, type ReminderSources } from "./reminders";

const TZ = "Asia/Jerusalem";
const none: ReminderSources = { logged: new Set(), events: [], tasks: [] };
const prefs = (over: Partial<NotificationPrefs>): NotificationPrefs => ({ ...DEFAULT_NOTIFICATION_PREFS, ...over });
const mealsOn = prefs({ meals: { enabled: true, times: { breakfast: "09:00", lunch: "14:00", dinner: "20:30", snack: null } } });
const calendarOn = (leadMinutes: number) => prefs({ calendar: { enabled: true, leadMinutes } });
/** What the worker asks at this moment. */
const at = (iso: string): Period => ({ from: new Date(Date.parse(iso) - CATCH_UP_MS), to: new Date(iso), timeZone: TZ });
const keys = (p: NotificationPrefs, sources: Partial<ReminderSources>, period: Period) => dueReminders(p, { ...none, ...sources }, period).map((r) => r.key);

describe("wallTime", () => {
  it.each([
    ["2026-01-15", "09:00", TZ, "2026-01-15T07:00:00.000Z"],
    ["2026-07-15", "09:00", TZ, "2026-07-15T06:00:00.000Z"],
    // Israel, Friday 27 March 2026: 02:00 jumps to 03:00.
    ["2026-03-27", "01:59", TZ, "2026-03-26T23:59:00.000Z"],
    ["2026-03-27", "02:30", TZ, "2026-03-27T00:30:00.000Z"],
    ["2026-03-27", "09:00", TZ, "2026-03-27T06:00:00.000Z"],
    // Sunday 25 October 2026: 01:30 comes twice; the first counts.
    ["2026-10-25", "01:30", TZ, "2026-10-24T22:30:00.000Z"],
    ["2026-10-25", "09:00", TZ, "2026-10-25T07:00:00.000Z"],
    ["2026-07-15", "00:00", "America/New_York", "2026-07-15T04:00:00.000Z"],
  ])("%s %s in %s", (day, time, zone, expected) => {
    expect(wallTime(day, time, zone).toISOString()).toBe(expected);
  });
});

describe("meals", () => {
  it("is due at its time and not a minute earlier", () => {
    expect(keys(mealsOn, {}, at("2026-12-28T06:59:59Z"))).toEqual([]);
    expect(dueReminders(mealsOn, none, at("2026-12-28T07:00:00Z"))).toEqual([
      { key: "nutrition:meal:2026-12-28:breakfast", at: new Date("2026-12-28T07:00:00Z"), module: "nutrition", kind: "nutrition.mealReminder", params: { meal: "breakfast" }, link: "/nutrition", meal: "breakfast", day: "2026-12-28" },
    ]);
  });
  it("is not due when that meal is logged that day; another meal or day does not count", () => {
    const now = at("2026-12-28T07:00:00Z");
    expect(keys(mealsOn, { logged: new Set(["2026-12-28:breakfast"]) }, now)).toEqual([]);
    expect(keys(mealsOn, { logged: new Set(["2026-12-28:lunch", "2026-12-27:breakfast"]) }, now)).toHaveLength(1);
  });
  it("catches up after a missed minute, but not after ten", () => {
    expect(keys(mealsOn, {}, at("2026-12-28T07:09:59Z"))).toHaveLength(1);
    expect(keys(mealsOn, {}, at("2026-12-28T07:10:00Z"))).toEqual([]);
  });
  it("catches up across midnight with the day it belongs to", () => {
    const late = prefs({ meals: { enabled: true, times: { breakfast: null, lunch: null, dinner: "23:58", snack: null } } });
    expect(keys(late, {}, at("2026-12-28T22:03:00Z"))).toEqual(["nutrition:meal:2026-12-28:dinner"]);
  });
  it("keeps the wall clock time over a clock change", () => {
    const week = dueReminders(mealsOn, none, { from: new Date("2026-03-26T00:00:00Z"), to: new Date("2026-03-28T00:00:00Z"), timeZone: TZ }).filter((r) => r.meal === "breakfast");
    expect(week.map((r) => r.at.toISOString())).toEqual(["2026-03-26T07:00:00.000Z", "2026-03-27T06:00:00.000Z"]);
  });
  it("sends nothing while the type or the master switch is off", () => {
    const now = at("2026-12-28T07:00:00Z");
    expect(keys(DEFAULT_NOTIFICATION_PREFS, {}, now)).toEqual([]);
    expect(keys({ ...mealsOn, enabled: false }, {}, now)).toEqual([]);
  });
});

describe("calendar", () => {
  const event = { googleId: "ev1", title: "Dentist", allDay: false, startAt: new Date("2026-12-28T12:30:00Z") };
  it.each([
    [0, "2026-12-28T12:30:00Z"],
    [15, "2026-12-28T12:15:00Z"],
    [1440, "2026-12-27T12:30:00Z"],
  ])("%i minutes before", (lead, when) => {
    expect(keys(calendarOn(lead), { events: [event] }, at(new Date(Date.parse(when) - 1000).toISOString()))).toEqual([]);
    const [reminder] = dueReminders(calendarOn(lead), { ...none, events: [event] }, at(when));
    expect(reminder).toMatchObject({ key: "calendar:ev1:2026-12-28T12:30:00.000Z", kind: "calendar.eventSoon", params: { title: "Dentist", at: "2026-12-28T12:30:00.000Z", minutes: lead }, link: "/calendar" });
  });
  it("a moved event is a new reminder", () => {
    const moved = { ...event, startAt: new Date("2026-12-28T13:30:00Z") };
    expect(keys(calendarOn(15), { events: [moved] }, at("2026-12-28T13:15:00Z"))).toEqual(["calendar:ev1:2026-12-28T13:30:00.000Z"]);
  });
  it("leaves out all-day events, and tells once about an event that is in two calendars", () => {
    expect(keys(calendarOn(15), { events: [{ ...event, allDay: true }] }, at("2026-12-28T12:15:00Z"))).toEqual([]);
    expect(keys(calendarOn(15), { events: [event, { ...event }] }, at("2026-12-28T12:15:00Z"))).toHaveLength(1);
  });
});

describe("tasks", () => {
  const task = { listId: "l1", id: "t1", title: "Pay", due: "2026-12-30" };
  const on = (daysBefore: number) => prefs({ tasks: { enabled: true, daysBefore, time: "09:00" } });
  it.each([
    [0, "2026-12-30T07:00:00Z"],
    [1, "2026-12-29T07:00:00Z"],
    [7, "2026-12-23T07:00:00Z"],
  ])("%i days before, at the time of day", (days, when) => {
    expect(dueReminders(on(days), { ...none, tasks: [task] }, at(when))).toEqual([
      { key: "tasks:l1:t1:2026-12-30", at: new Date(when), module: "tasks", kind: "tasks.due", params: { title: "Pay", daysBefore: days }, link: "/tasks" },
    ]);
    expect(keys(on(days), { tasks: [task] }, at(new Date(Date.parse(when) + 86_400_000).toISOString()))).toEqual([]);
  });
  it("needs Google only when a reminder time falls in the period", () => {
    expect(taskMoments(on(0), at("2026-12-30T06:59:00Z"))).toEqual([]);
    expect(taskMoments(on(0), at("2026-12-30T07:03:00Z"))).toHaveLength(1);
    expect(taskMoments(readNotificationPrefs(null), at("2026-12-30T07:03:00Z"))).toEqual([]);
  });
});

it("the phone's list for the day and the worker's minutes agree on every key and time", () => {
  const all = { ...mealsOn, ...calendarOn(30), meals: mealsOn.meals, tasks: { enabled: true, daysBefore: 1, time: "08:00" } };
  const sources: ReminderSources = {
    logged: new Set(),
    events: [{ googleId: "e", title: "x", allDay: false, startAt: new Date("2026-12-28T16:07:00Z") }],
    tasks: [{ listId: "l", id: "t", title: "y", due: "2026-12-29" }],
  };
  const from = Date.parse("2026-12-28T00:00:00Z");
  const list = dueReminders(all, sources, { from: new Date(from), to: new Date(from + 86_400_000), timeZone: TZ });
  const minutes = new Map<string, number>();
  for (let ms = from + 60_000; ms <= from + 86_400_000; ms += 60_000) {
    for (const r of dueReminders(all, sources, at(new Date(ms).toISOString()))) minutes.set(r.key, minutes.get(r.key) ?? ms);
  }
  expect(list).toHaveLength(5);
  expect([...minutes]).toEqual(list.map((r) => [r.key, r.at.getTime()]));
});
