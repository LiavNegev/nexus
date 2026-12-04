import type { Database } from "@panel/db";
import { getCalendarState, listEventsInRange, type EventView } from "../calendar-store";
import { emptyBrief, fitItems, type Brief, type BriefContext } from "./types";

const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/**
 * Today and tomorrow, the way the home calendar card always showed them. The server runs in the
 * home's time zone (TZ), so local midnight here is the user's midnight.
 */
export function agendaDays(events: EventView[], now: Date): { today: EventView[]; tomorrow: EventView[] } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  // An all-day event belongs to the days in its date range; a timed one to the day it starts (or today, if already running).
  const onDay = (event: EventView, day: Date) =>
    event.allDay && event.startDate && event.endDate
      ? event.startDate <= dateKey(day) && event.endDate > dateKey(day)
      : dateKey(new Date(Math.max(new Date(event.start).getTime(), today.getTime()))) === dateKey(day);
  return {
    // Events that already ended today are noise on a "what is next" card.
    today: events.filter((e) => onDay(e, today) && (e.allDay || new Date(e.end) > now)),
    tomorrow: events.filter((e) => onDay(e, tomorrow)),
  };
}

export async function calendarBrief(db: Database, ctx: BriefContext, href: string): Promise<Brief> {
  const state = await getCalendarState(db, ctx.ownerId, ctx.items);
  const account = state.account;
  if (!account) return emptyBrief("calendar", href, { status: "not_configured", reason: "not_connected" });
  if (account.status === "needs_auth") return emptyBrief("calendar", href, { status: "not_configured", reason: "not_connected", updatedAt: account.lastSyncAt });

  const { now } = ctx;
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
  const days = agendaDays(await listEventsInRange(db, ctx.ownerId, from, to, ctx.items), now);
  const next = [...days.today, ...days.tomorrow];
  const { items, more } = fitItems(next);
  return emptyBrief("calendar", href, {
    // A connection that broke still shows the last synced events, with a warning.
    status: account.status === "error" ? "warning" : "ok",
    reason: account.status === "error" ? "sync_failed" : null,
    figures: [{ key: "today", value: days.today.length, unit: "count" }],
    items: items.map((e) => ({ text: e.title || "—", meta: e.allDay ? (e.startDate ?? null) : e.start, tone: null })),
    more,
    updatedAt: account.lastSyncAt,
    detail: { today: days.today, tomorrow: days.tomorrow },
  });
}
