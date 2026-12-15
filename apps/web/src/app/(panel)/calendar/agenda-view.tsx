"use client";

import type { TaskView } from "@panel/core/google-tasks";
import { CircleCheckBig, MapPin } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEventTitle } from "@/lib/event-title";
import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { addDays, AGENDA_DAYS, overlapsDay, sameDay, toDateString } from "./date-utils";
import { useTimeFormat } from "./event-chip";
import { eventColor, type ColorMap } from "./event-colors";
import type { CalendarEvent } from "./use-calendar";

interface AgendaViewProps {
  from: Date;
  events: CalendarEvent[];
  colors: ColorMap;
  onOpenEvent: (event: CalendarEvent) => void;
  /** Open tasks with a due date: listed read-only under the day's events. */
  tasks?: TaskView[];
}

/** The next 30 days as a list; days without events are skipped. */
export function AgendaView({ from, events, colors, onOpenEvent, tasks = [] }: AgendaViewProps) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const eventTitle = useEventTitle();
  const time = useTimeFormat();
  const dayFormat = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
  const today = new Date();

  const days = Array.from({ length: AGENDA_DAYS }, (_, index) => addDays(from, index))
    .map((day) => ({
      day,
      events: events
        .filter((event) => overlapsDay(event, day))
        .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime()),
      tasks: tasks.filter((task) => task.due === toDateString(day)),
    }))
    .filter((entry) => entry.events.length > 0 || entry.tasks.length > 0);

  if (days.length === 0) return <Card className="text-muted">{t("noEvents")}</Card>;

  return (
    <div className="flex flex-col gap-4">
      {days.map(({ day, events: dayEvents, tasks: dayTasks }) => (
        <section key={day.getTime()}>
          <h2 className={cn("mb-1.5 px-1 text-sm font-semibold", sameDay(day, today) ? "text-accent-ink" : "text-muted")}>
            {sameDay(day, today) ? `${t("today")} · ` : ""}
            {dayFormat.format(day)}
          </h2>
          <Card className="divide-y divide-border p-0">
            {dayEvents.map((event) => (
              <button
                key={event.id}
                type="button"
                onClick={() => onOpenEvent(event)}
                className="glow flex w-full cursor-pointer items-stretch gap-3 px-4 py-2.5 text-start transition hover:bg-surface-2/60"
              >
                <span className="w-1 shrink-0 rounded-full" style={{ backgroundColor: eventColor(event, colors) }} />
                <span className="w-24 shrink-0 text-sm text-muted font-mono tabular-nums">
                  {event.allDay ? t("allDay") : `${time.format(event.start)}–${time.format(event.end)}`}
                </span>
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate text-start font-medium">{eventTitle(event.title) || "—"}</span>
                  {event.location && (
                    <span className="flex items-center gap-1 truncate text-xs text-muted">
                      <MapPin aria-hidden className="size-3 shrink-0" />
                      <span className="truncate">{event.location}</span>
                    </span>
                  )}
                </span>
              </button>
            ))}
            {dayTasks.map((task) => (
              <div key={task.id} className="flex items-center gap-3 px-4 py-2.5 text-muted">
                <span className="w-1 shrink-0 self-stretch rounded-full border border-dashed border-border" />
                <span className="w-24 shrink-0 text-sm">{t("allDay")}</span>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
                  <CircleCheckBig aria-hidden className="size-3.5 shrink-0" />
                  <span dir="auto" className="truncate">{task.title || "—"}</span>
                </span>
              </div>
            ))}
          </Card>
        </section>
      ))}
    </div>
  );
}
