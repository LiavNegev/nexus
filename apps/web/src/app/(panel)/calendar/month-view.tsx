"use client";

import { useLocale, useTranslations } from "next-intl";
import { cn } from "@/lib/cn";
import type { TaskView } from "@panel/core/google-tasks";
import { monthGrid, overlapsDay, sameDay, toDateString } from "./date-utils";
import { EventChip, type ColorMap } from "./event-chip";
import { TaskChip } from "./task-chip";
import type { CalendarEvent } from "./use-calendar";

const MAX_CHIPS = 3;

interface MonthViewProps {
  anchor: Date;
  events: CalendarEvent[];
  colors: ColorMap;
  onOpenEvent: (event: CalendarEvent) => void;
  onNewEvent: (day: Date) => void;
  onOpenDay: (day: Date) => void;
  /** Open tasks with a due date: shown read-only as small all-day markers. */
  tasks?: TaskView[];
}

export function MonthView({ anchor, events, colors, onOpenEvent, onNewEvent, onOpenDay, tasks = [] }: MonthViewProps) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const days = monthGrid(anchor);
  const today = new Date();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="grid grid-cols-7 border-b border-border text-center text-xs font-medium text-muted">
        {days.slice(0, 7).map((day) => (
          <div key={day.getDay()} className="py-2">
            {weekday.format(day)}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 grid-rows-6">
        {days.map((day, index) => {
          // All-day events first, then by start time.
          const dayEvents = events
            .filter((event) => overlapsDay(event, day))
            .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime());
          const dayTasks = tasks.filter((task) => task.due === toDateString(day));
          const outside = day.getMonth() !== anchor.getMonth();
          const isToday = sameDay(day, today);
          return (
            <div
              key={day.getTime()}
              onClick={() => onNewEvent(day)}
              className={cn(
                "flex min-h-20 min-w-0 cursor-pointer flex-col gap-0.5 border-border p-1 transition hover:bg-surface-2/60 sm:min-h-28",
                index % 7 !== 6 && "border-e",
                index < 35 && "border-b",
                outside && "bg-bg/60",
              )}
            >
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenDay(day);
                }}
                className={cn(
                  "mb-0.5 flex size-6 cursor-pointer items-center justify-center self-start rounded-full text-xs font-medium tabular-nums hover:bg-surface-2",
                  isToday && "bg-accent text-accent-fg hover:bg-accent",
                  outside && !isToday && "text-muted",
                )}
              >
                {day.getDate()}
              </button>
              {dayEvents.slice(0, MAX_CHIPS).map((event) => (
                <EventChip key={event.id} event={event} colors={colors} onOpen={onOpenEvent} className="[&>span:first-child]:hidden sm:[&>span:first-child]:inline" />
              ))}
              {dayTasks.slice(0, MAX_CHIPS).map((task) => (
                <TaskChip key={task.id} task={task} />
              ))}
              {dayEvents.length > MAX_CHIPS && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenDay(day);
                  }}
                  className="cursor-pointer px-1.5 text-start text-xs font-medium text-muted hover:text-accent"
                >
                  {t("more", { count: dayEvents.length - MAX_CHIPS })}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
