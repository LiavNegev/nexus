"use client";

import { useLocale } from "next-intl";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { addDays, DAY_MS, isWeekend, overlapsDay, placeInLanes, sameDay, startOfDay } from "./date-utils";
import { EventChip, useTimeFormat, type ColorMap } from "./event-chip";
import type { CalendarEvent } from "./use-calendar";

const HOUR_PX = 48;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const MIN_EVENT_PX = 20;

interface TimeGridProps {
  /** First day shown. */
  from: Date;
  /** 7 for a week, 1 for a single day. */
  dayCount: number;
  events: CalendarEvent[];
  colors: ColorMap;
  onOpenEvent: (event: CalendarEvent) => void;
  /** Clicking an empty slot: the day and the hour that was clicked. */
  onNewEvent: (start: Date) => void;
  /** Routines that are shown (not hidden): drawn quieter. */
  routineIds?: ReadonlySet<string>;
}

/** Week and day views: all-day events on top, timed events on an hourly grid. */
export function TimeGrid({ from, dayCount, events, colors, onOpenEvent, onNewEvent, routineIds }: TimeGridProps) {
  const locale = useLocale();
  const time = useTimeFormat();
  const scroller = useRef<HTMLDivElement>(null);
  const days = Array.from({ length: dayCount }, (_, index) => addDays(from, index));
  const now = new Date();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const columns = { gridTemplateColumns: `3rem repeat(${dayCount}, minmax(0, 1fr))` };

  // Open at early morning rather than at midnight.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 7 * HOUR_PX;
  }, []);

  // Anything that is all-day or spans more than a day goes to the top row.
  const isBanner = (event: CalendarEvent) => event.allDay || event.end.getTime() - event.start.getTime() >= DAY_MS;

  return (
    // Header and grid share one scroll container, so their columns always line up
    // (a separate header would be wider than the grid by the width of the scrollbar).
    <div ref={scroller} className="card max-h-[75vh] overflow-y-auto">
      <div className="sticky top-0 z-20 grid border-b border-border bg-surface" style={columns}>
        <div />
        {days.map((day) => {
          const isToday = sameDay(day, now);
          return (
            <div key={day.getTime()} className="min-w-0 border-s border-border px-1 py-1.5">
              <div className={cn("flex items-baseline justify-center gap-1.5 text-xs font-medium", isToday ? "text-accent-ink" : "text-muted")}>
                <span>{weekday.format(day)}</span>
                <span className={cn("font-mono text-base tabular-nums", isToday ? "font-bold" : "text-text")}>{day.getDate()}</span>
              </div>
              <div className="mt-1 flex flex-col gap-0.5">
                {events
                  .filter((event) => isBanner(event) && overlapsDay(event, day))
                  .map((event) => (
                    <EventChip key={event.id} event={event} colors={colors} onOpen={onOpenEvent} showTime={false} quiet={routineIds?.has(event.id)} />
                  ))}
              </div>
            </div>
          );
        })}
      </div>

      <div>
        <div className="relative grid" style={{ ...columns, height: 24 * HOUR_PX }}>
          <div className="relative">
            {HOURS.slice(1).map((hour) => (
              <div key={hour} className="absolute inset-x-0 -translate-y-1/2 pe-2 text-end font-mono text-xs text-muted tabular-nums" style={{ top: hour * HOUR_PX }}>
                {time.format(new Date(2000, 0, 1, hour))}
              </div>
            ))}
          </div>
          {days.map((day) => {
            const dayStart = startOfDay(day).getTime();
            const timed = placeInLanes(events.filter((event) => !isBanner(event) && overlapsDay(event, day)));
            return (
              <div
                key={day.getTime()}
                className={cn("relative cursor-pointer border-s border-border", isWeekend(day) && "bg-surface-2/50")}
                onClick={(event) => {
                  const offset = event.clientY - event.currentTarget.getBoundingClientRect().top;
                  const hour = Math.min(23, Math.max(0, Math.floor(offset / HOUR_PX)));
                  onNewEvent(new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour));
                }}
              >
                {HOURS.slice(1).map((hour) => (
                  <div key={hour} className="absolute inset-x-0 border-t border-border/60" style={{ top: hour * HOUR_PX }} />
                ))}
                {sameDay(day, now) && (
                  // Now: an orange 2px line with a dot on the start edge.
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 z-10 h-0.5 -translate-y-1/2 bg-accent"
                    style={{ top: ((now.getTime() - dayStart) / DAY_MS) * 24 * HOUR_PX }}
                  >
                    <span className="absolute top-1/2 -start-1 size-2 -translate-y-1/2 rounded-full bg-accent" />
                  </div>
                )}
                {timed.map(({ item, lane, lanes }) => {
                  // Clip to this day, for events that cross midnight.
                  const startMs = Math.max(item.start.getTime(), dayStart);
                  const endMs = Math.min(item.end.getTime(), dayStart + DAY_MS);
                  const top = ((startMs - dayStart) / DAY_MS) * 24 * HOUR_PX;
                  const height = Math.max(MIN_EVENT_PX, ((endMs - startMs) / DAY_MS) * 24 * HOUR_PX - 2);
                  return (
                    <div
                      key={item.id}
                      className="absolute px-0.5"
                      style={{ top, height, insetInlineStart: `${(lane / lanes) * 100}%`, width: `${100 / lanes}%` }}
                    >
                      <EventChip event={item} colors={colors} onOpen={onOpenEvent} showTime={height >= 34} quiet={routineIds?.has(item.id)} className="h-full flex-wrap content-start items-start" />
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
