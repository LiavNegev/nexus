"use client";

import { useLocale } from "next-intl";
import type { CSSProperties } from "react";
import { useDisplayPrefs } from "@/components/display-prefs";
import { cn } from "@/lib/cn";
import { eventColor, type ColorMap } from "./event-colors";
import type { CalendarEvent } from "./use-calendar";

export type { ColorMap };

export function useTimeFormat() {
  const locale = useLocale();
  const { timeFormat } = useDisplayPrefs();
  // The person's choice (Settings > Display). 24-hour is the default: shorter, and what Israeli calendars use.
  return new Intl.DateTimeFormat(locale, timeFormat === "12h" ? { hour: "numeric", minute: "2-digit", hourCycle: "h12" } : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/**
 * One event as a compact button in Nexus's own style: a soft tint of the event's color, a bar in
 * the full color on the start edge, and the normal text color (never white on the color). Title
 * first, then the time. Whether it repeats is shown in the event dialog, not here.
 */
export function EventChip({
  event,
  colors,
  onOpen,
  showTime = true,
  className,
  timeClassName,
}: {
  event: CalendarEvent;
  colors: ColorMap;
  onOpen: (event: CalendarEvent) => void;
  showTime?: boolean;
  className?: string;
  timeClassName?: string;
}) {
  const time = useTimeFormat();
  return (
    <button
      type="button"
      onClick={(clickEvent) => {
        clickEvent.stopPropagation();
        onOpen(event);
      }}
      style={{ "--chip": eventColor(event, colors) } as CSSProperties}
      className={cn("event-chip glow flex w-full min-w-0 cursor-pointer items-center gap-1 overflow-hidden rounded-md ps-2.5 pe-1.5 py-0.5 text-start text-xs leading-4 text-text", className)}
    >
      <span aria-hidden className="absolute inset-y-0.5 start-0.5 w-[3px] rounded-full bg-(--chip)" />
      {/* dir="auto": an English title in the Hebrew page is cut at its own end ("Wake u…"). */}
      <span dir="auto" className="min-w-0 flex-1 truncate font-medium">
        {event.title || "—"}
      </span>
      {showTime && !event.allDay && <span className={cn("shrink-0 font-mono text-muted tabular-nums", timeClassName)}>{time.format(event.start)}</span>}
    </button>
  );
}
