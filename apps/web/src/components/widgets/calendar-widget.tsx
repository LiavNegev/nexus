"use client";

import type { CalendarAgendaData } from "@panel/core/spaces/widgets";
import { useLocale, useTranslations } from "next-intl";
import type { WidgetProps } from "./types";
import { WidgetFrame } from "./widget-frame";

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

export function CalendarWidget({ title, data, href }: WidgetProps<CalendarAgendaData>) {
  const t = useTranslations("widgets.calendar");
  const locale = useLocale();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const dayLabel = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "short" });

  // A timed event belongs to the day it starts on (or today if it is already running).
  const groups = new Map<string, { date: Date; events: CalendarAgendaData["events"] }>();
  for (const event of data.events) {
    if (!event.allDay && new Date(event.end) <= now) continue;
    const start = event.allDay && event.startDate ? new Date(`${event.startDate}T00:00:00`) : new Date(event.start);
    const date = new Date(Math.max(new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime(), today.getTime()));
    const group = groups.get(dayKey(date)) ?? { date, events: [] };
    group.events.push(event);
    groups.set(dayKey(date), group);
  }
  const label = (date: Date) => {
    const diff = Math.round((date.getTime() - today.getTime()) / 86_400_000);
    return diff === 0 ? t("today") : diff === 1 ? t("tomorrow") : dayLabel.format(date);
  };

  return (
    <WidgetFrame title={title} href={href}>
      {groups.size === 0 ? (
        <p className="text-muted">{t("empty")}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {[...groups.values()].map((group) => (
            <div key={group.date.getTime()}>
              <h4 className="text-xs font-semibold text-muted">{label(group.date)}</h4>
              <ul className="flex flex-col gap-0.5">
                {group.events.map((event) => (
                  <li key={event.id} className="flex gap-2">
                    <span className="w-12 shrink-0 text-muted font-mono tabular-nums">{event.allDay ? t("allDay") : time.format(new Date(event.start))}</span>
                    <span className="min-w-0 truncate font-medium">{event.title || "—"}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </WidgetFrame>
  );
}
