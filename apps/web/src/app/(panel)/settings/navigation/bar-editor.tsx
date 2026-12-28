"use client";

import { moveNavItem } from "@panel/core/nav";
import { LOCKED_NAV_ITEMS, NAV_ITEMS, type NavItem, type NavPrefs } from "@panel/core/preferences";
import { ChevronDown, ChevronUp, GripVertical, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { NavItemIcon, useNavItemLabel } from "@/components/nav-items";
import { Button, Card, Switch } from "@/components/ui";
import { cn } from "@/lib/cn";
import { SaveStatus } from "../save-status";
import { useSaved } from "../use-saved";

/** Dragging this close to the top or bottom of the screen (header and bar included) scrolls the page. */
const EDGE = 110;
const SCROLL_STEP = 9;

interface Drag {
  item: NavItem;
  from: number;
  to: number;
  /** How far the row follows the finger, in px. */
  offset: number;
  rowHeight: number;
}

const arrowButton = "grid h-11 w-9 cursor-pointer place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-30";

/**
 * Order and visibility of the phone's bottom bar. Rows move by dragging the handle (mouse or
 * touch), with the arrow buttons, or with the arrow keys on the handle. All rows are equally
 * high, so a drag is only arithmetic: the distance divided by the height of a row.
 */
export function BarEditor({ initial, available }: { initial: NavPrefs; available: NavItem[] }) {
  const t = useTranslations("settings.bar");
  const label = useNavItemLabel();
  const { value: prefs, save, status } = useSaved("/api/v1/me/navigation", initial);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const pointer = useRef<{ startY: number; y: number; frame: number } | null>(null);
  const refocus = useRef<{ item: NavItem; control: string } | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const rows = prefs.order.filter((item) => available.includes(item));
  const isDefault = prefs.hidden.length === 0 && prefs.order.every((item, index) => item === NAV_ITEMS[index]);

  const move = (item: NavItem, to: number) => {
    if (to < 0 || to >= rows.length || rows[to] === item) return;
    save({ ...prefs, order: moveNavItem(prefs.order, available, item, to) });
    setAnnouncement(t("moved", { name: label(item), position: to + 1, total: rows.length }));
  };

  // Moving a row in the page takes the focus off its button: give it back, for repeated presses.
  useEffect(() => {
    const wanted = refocus.current;
    if (!wanted) return;
    refocus.current = null;
    const row = list.current?.querySelector(`[data-item="${wanted.item}"]`);
    const button = row?.querySelector<HTMLButtonElement>(`[data-control="${wanted.control}"]:not(:disabled)`) ?? row?.querySelector<HTMLButtonElement>("[data-control]:not(:disabled)");
    button?.focus();
  });

  const step = (item: NavItem, index: number, by: number, control: string) => {
    refocus.current = { item, control };
    move(item, index + by);
  };

  useEffect(() => () => void (pointer.current && cancelAnimationFrame(pointer.current.frame)), []);

  /** Where the row is for the pointer now, page scrolling included. */
  const follow = () => {
    const current = pointer.current;
    if (!current) return;
    setDrag((d) => {
      if (!d) return d;
      const offset = Math.min((rows.length - 1 - d.from) * d.rowHeight, Math.max(-d.from * d.rowHeight, current.y + window.scrollY - current.startY));
      return { ...d, offset, to: d.from + Math.round(offset / d.rowHeight) };
    });
  };

  const autoScroll = () => {
    const current = pointer.current;
    if (!current) return;
    const by = current.y < EDGE ? -SCROLL_STEP : current.y > window.innerHeight - EDGE ? SCROLL_STEP : 0;
    if (by) {
      window.scrollBy(0, by);
      follow();
    }
    current.frame = requestAnimationFrame(autoScroll);
  };

  const start = (event: PointerEvent<HTMLButtonElement>, item: NavItem, index: number) => {
    if (event.button !== 0 || drag) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current = { startY: event.clientY + window.scrollY, y: event.clientY, frame: requestAnimationFrame(autoScroll) };
    setDrag({ item, from: index, to: index, offset: 0, rowHeight: event.currentTarget.closest("li")!.offsetHeight });
  };
  const stop = (drop: boolean) => {
    if (!pointer.current || !drag) return;
    cancelAnimationFrame(pointer.current.frame);
    pointer.current = null;
    setDrag(null);
    if (drop) move(drag.item, drag.to);
  };

  const onHandleKey = (event: KeyboardEvent, item: NavItem, index: number) => {
    if (event.key === "Escape") stop(false);
    const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!by || drag) return;
    event.preventDefault();
    step(item, index, by, "handle");
  };

  /** While dragging, the rows in between make room. */
  const shift = (index: number): number => {
    if (!drag) return 0;
    if (index === drag.from) return drag.offset;
    if (index > drag.from && index <= drag.to) return -drag.rowHeight;
    if (index < drag.from && index >= drag.to) return drag.rowHeight;
    return 0;
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-0">
        <ul ref={list} aria-label={t("title")} className={cn(drag && "select-none")}>
          {rows.map((item, index) => {
            const name = label(item);
            const shown = !prefs.hidden.includes(item);
            const dragged = drag?.item === item;
            return (
              <li
                key={item}
                data-item={item}
                style={drag ? { transform: `translateY(${shift(index)}px)` } : undefined}
                className={cn(
                  "relative flex h-14 items-center gap-1 border-border ps-1 pe-2 not-last:border-b sm:gap-2",
                  drag && !dragged && "transition-transform duration-150",
                  dragged && "z-10 rounded-xl border-b-0 bg-surface-2 shadow-lg ring-1 ring-accent",
                )}
              >
                <button
                  type="button"
                  data-control="handle"
                  aria-label={t("drag", { name })}
                  title={t("drag", { name })}
                  // touch-none: the finger moves the row; everywhere else it still scrolls the page.
                  className={cn("grid h-11 w-10 shrink-0 touch-none place-items-center rounded-lg text-muted hover:text-text", dragged ? "cursor-grabbing" : "cursor-grab")}
                  onPointerDown={(event) => start(event, item, index)}
                  onPointerMove={(event) => {
                    if (!pointer.current || !dragged) return;
                    pointer.current.y = event.clientY;
                    follow();
                  }}
                  onPointerUp={() => stop(true)}
                  onPointerCancel={() => stop(false)}
                  onKeyDown={(event) => onHandleKey(event, item, index)}
                >
                  <GripVertical aria-hidden className="size-5" />
                </button>
                <NavItemIcon item={item} className={cn("size-5 shrink-0", !shown && "text-muted opacity-60")} />
                <span className={cn("min-w-0 flex-1 truncate ps-1 text-sm font-medium", !shown && "text-muted")}>{name}</span>
                <button type="button" data-control="up" className={arrowButton} disabled={index === 0} aria-label={t("up", { name })} title={t("up", { name })} onClick={() => step(item, index, -1, "up")}>
                  <ChevronUp aria-hidden className="size-4" />
                </button>
                <button type="button" data-control="down" className={arrowButton} disabled={index === rows.length - 1} aria-label={t("down", { name })} title={t("down", { name })} onClick={() => step(item, index, 1, "down")}>
                  <ChevronDown aria-hidden className="size-4" />
                </button>
                {LOCKED_NAV_ITEMS.includes(item) ? (
                  <span className="w-15 shrink-0 text-center text-xs text-muted">{t("always")}</span>
                ) : (
                  <Switch checked={shown} label={t("show", { name })} onChange={(on) => save({ ...prefs, hidden: on ? prefs.hidden.filter((h) => h !== item) : [...prefs.hidden, item] })} />
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <p className="text-sm text-muted">{t("hint")}</p>
      <Button variant="outline" className="self-start" disabled={isDefault} onClick={() => save({ order: [...NAV_ITEMS], hidden: [] })}>
        <RotateCcw aria-hidden className="size-4" />
        {t("restore")}
      </Button>
      <SaveStatus status={status} />
    </div>
  );
}
