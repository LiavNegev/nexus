"use client";

import { displayEventTitle } from "@panel/core/calendar-display";
import { useLocale } from "next-intl";
import type { CSSProperties } from "react";
import { useTimeFormat } from "@/components/display-prefs";
import { cn } from "@/lib/cn";
import { eventColor, type ColorMap } from "./event-colors";
import type { CalendarEvent } from "./use-calendar";

export type { ColorMap };

export { useTimeFormat };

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
  quiet = false,
}: {
  event: CalendarEvent;
  colors: ColorMap;
  onOpen: (event: CalendarEvent) => void;
  showTime?: boolean;
  className?: string;
  /** Drawn at lower opacity (a routine that is shown rather than hidden). */
  quiet?: boolean;
}) {
  const time = useTimeFormat();
  const title = displayEventTitle(event.title, useLocale()) || "—";
  return (
    <button
      type="button"
      onClick={(clickEvent) => {
        clickEvent.stopPropagation();
        onOpen(event);
      }}
      // The tooltip carries what a narrow chip cannot: the time and the full title.
      title={event.allDay ? title : `${time.format(event.start)} ${title}`}
      style={{ "--chip": eventColor(event, colors) } as CSSProperties}
      className={cn("event-chip glow flex w-full min-w-0 cursor-pointer items-center gap-1 overflow-hidden rounded-md ps-2.5 pe-1.5 py-0.5 text-start text-xs leading-4 text-text", quiet && "opacity-60", className)}
    >
      <span aria-hidden className="absolute inset-y-0.5 start-0.5 w-[3px] rounded-full bg-(--chip)" />
      {/* dir="auto": an English title in the Hebrew page is cut at its own end ("Wake u…"). */}
      <span dir="auto" className="min-w-0 flex-1 truncate font-medium">
        {title}
      </span>
      {showTime && !event.allDay && <span className="shrink-0 font-mono text-muted tabular-nums">{time.format(event.start)}</span>}
    </button>
  );
}
