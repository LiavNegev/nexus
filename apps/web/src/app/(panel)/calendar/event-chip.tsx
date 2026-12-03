"use client";

import { Repeat } from "lucide-react";
import { useLocale } from "next-intl";
import { cn } from "@/lib/cn";
import { eventColor, textOn, type ColorMap } from "./event-colors";
import type { CalendarEvent } from "./use-calendar";

export type { ColorMap };

export function useTimeFormat() {
  const locale = useLocale();
  // 24-hour clock in both languages: shorter, and what Israeli calendars use.
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/**
 * One event as a compact button, filled with the event's color as in Google
 * Calendar. The text switches between white and dark to stay readable on it.
 */
export function EventChip({
  event,
  colors,
  onOpen,
  showTime = true,
  className,
}: {
  event: CalendarEvent;
  colors: ColorMap;
  onOpen: (event: CalendarEvent) => void;
  showTime?: boolean;
  className?: string;
}) {
  const time = useTimeFormat();
  const background = eventColor(event, colors);
  return (
    <button
      type="button"
      onClick={(clickEvent) => {
        clickEvent.stopPropagation();
        onOpen(event);
      }}
      style={{ backgroundColor: background, color: textOn(background) }}
      className={cn(
        "flex w-full min-w-0 cursor-pointer items-center gap-1 overflow-hidden rounded px-1.5 py-0.5 text-start text-xs leading-4 transition hover:brightness-110",
        className,
      )}
    >
      {showTime && !event.allDay && <span className="shrink-0 font-mono tabular-nums opacity-85">{time.format(event.start)}</span>}
      <span className="min-w-0 flex-1 truncate font-medium">{event.title || "—"}</span>
      {event.recurring && <Repeat aria-hidden className="size-3 shrink-0 opacity-85" />}
    </button>
  );
}
