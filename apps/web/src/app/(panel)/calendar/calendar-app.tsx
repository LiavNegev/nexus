"use client";

import type { CalendarState } from "@panel/core/calendar-store";
import { findRoutineIds } from "@panel/core/calendar-display";
import { ChevronLeft, ChevronRight, EyeOff, ListChecks, MoreVertical, Plus, RefreshCw } from "lucide-react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { ShareButton } from "@/components/share-button";
import { SharedBanner } from "@/components/shared-banner";
import { Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { canEdit, isOwner, type InstanceView } from "@/lib/instance";
import { TasksPanel } from "../tasks/tasks-panel";
import { useDueTasks } from "../tasks/use-tasks";
import { relativeTime } from "@/lib/format";
import { useMediaQuery } from "@/lib/use-media-query";
import { AgendaView } from "./agenda-view";
import { ConnectPanel } from "./connect-panel";
import { eventColorVar, nearestColorId } from "./event-colors";
import { addDays, shiftAnchor, startOfDay, type CalendarViewMode } from "./date-utils";
import { EventDialog, type DialogTarget } from "./event-dialog";
import { MonthView } from "./month-view";
import { TimeGrid } from "./time-grid";
import { useHideRoutines, useShowTasks } from "./use-calendar-prefs";
import { useCalendar, useViewMode, type CalendarError, type CalendarEvent } from "./use-calendar";

const VIEWS: CalendarViewMode[] = ["month", "week", "day", "agenda"];

/** Which tasks the side panel shows (the viewer's own unless a tasks instance was asked for) and where the owner reconnects. */
export interface TasksSide {
  view: InstanceView;
  connectHref?: string;
}

export function CalendarApp({
  initialState,
  flash,
  instance,
  tasks,
}: {
  initialState: CalendarState;
  flash: string | null;
  instance: InstanceView;
  tasks: TasksSide;
}) {
  const t = useTranslations("calendar");
  const tModule = useTranslations("modules.calendar");
  const tShared = useTranslations("sharing");
  const tTasks = useTranslations("tasks");
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 30_000 });
  const [view, setView] = useViewMode();
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [dialog, setDialog] = useState<DialogTarget | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<CalendarError | null>(null);
  const [reconnect, setReconnect] = useState(false);
  // Wide screens (the lg breakpoint) show the tasks beside the calendar; phones show only the calendar.
  const wide = useMediaQuery("(min-width: 64rem)");
  // Due dates are drawn into the calendar only for the viewer's own tasks on their own calendar.
  const dueTasksAll = useDueTasks(instance.instanceId === null && tasks.view.instanceId === null);
  const [hideRoutines, setHideRoutines] = useHideRoutines();
  const [showTasks, setShowTasks] = useShowTasks();
  const dueTasks = useMemo(() => (showTasks ? dueTasksAll : []), [showTasks, dueTasksAll]);
  // Phones get one compact toolbar row, a floating "new event" button and an overflow menu.
  const roomy = useMediaQuery("(min-width: 40rem)");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const calendar = useCalendar(initialState, view, anchor, instance.instanceId);
  const { state, connected, events, range, request } = calendar;
  const colors = useMemo(() => new Map(state.calendars.map((c) => [c.id, c.color])), [state.calendars]);
  const mayEdit = canEdit(instance);
  const owner = isOwner(instance);
  const canWrite = mayEdit && state.calendars.some((c) => c.writable);
  const openEvent = (event: CalendarEvent) => {
    if (mayEdit) setDialog({ kind: "edit", event });
  };
  // Right after connecting, the first import is still running in the background.
  const importing = state.account?.status === "connected" && state.account.lastSyncAt === null;

  useEffect(() => {
    if (!importing) return;
    const timer = setInterval(() => void request("GET", ""), 3000);
    return () => clearInterval(timer);
  }, [importing, request]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  if (!connected && !owner) {
    // Connecting Google is the owner's job; a guest just sees that nothing is there yet.
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-2xl font-bold">{tModule("name")}</h1>
        <SharedBanner view={instance} />
        <Card className="text-muted">{tShared("notConnected")}</Card>
      </div>
    );
  }

  if (!connected || reconnect) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-2xl font-bold">{tModule("name")}</h1>
        <ConnectPanel account={state.account} serverClient={state.serverClient} flash={flash} onCancel={connected ? () => setReconnect(false) : undefined} />
      </div>
    );
  }

  const title = (() => {
    const last = addDays(range.to, -1);
    if (view === "month") return new Intl.DateTimeFormat(locale, roomy ? { month: "long", year: "numeric" } : { month: "short", year: "numeric" }).format(anchor);
    if (view === "day") return new Intl.DateTimeFormat(locale, roomy ? { weekday: "long", day: "numeric", month: "long", year: "numeric" } : { weekday: "short", day: "numeric", month: "short" }).format(anchor);
    return new Intl.DateTimeFormat(locale, roomy ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" }).formatRange(range.from, last);
  })();

  const sync = async () => {
    setSyncing(true);
    setError(await request("POST", "/sync"));
    setSyncing(false);
  };

  const openDay = (day: Date) => {
    setAnchor(startOfDay(day));
    setView("day");
  };
  const newEvent = (start: Date, allDay: boolean) => {
    if (canWrite) setDialog({ kind: "new", start, allDay });
  };
  const newEventNow = () => {
    // Default: the next full hour on the day being viewed.
    const base = view === "month" || view === "agenda" ? new Date() : anchor;
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.min(23, new Date().getHours() + 1));
    newEvent(start, false);
  };

  // Arrows point "back" and "forward" in reading direction.
  const Back = locale === "he" ? ChevronRight : ChevronLeft;
  const Forward = locale === "he" ? ChevronLeft : ChevronRight;
  const all = events ?? [];
  const routineIds = findRoutineIds(all, range);
  const list = hideRoutines && view !== "day" ? all.filter((event) => !routineIds.has(event.id)) : all;
  const quietIds = hideRoutines ? undefined : routineIds;
  const hasRoutineToggle = view !== "day";

  const refreshButton = (
    <Button variant="outline" onClick={sync} disabled={syncing} title={t("sync")} aria-label={t("sync")} className="px-3">
      <RefreshCw aria-hidden className={cn("size-4", syncing && "animate-spin")} />
    </Button>
  );
  const navButtons = (
    <div className="flex items-center gap-1">
      <Button variant="outline" className="size-9 px-0 sm:size-10" onClick={() => setAnchor(shiftAnchor(view, anchor, -1))} aria-label={t("previous")} title={t("previous")}>
        <Back aria-hidden className="size-4" />
      </Button>
      <Button variant="outline" className="h-9 px-2.5 sm:h-10 sm:px-4" onClick={() => setAnchor(startOfDay(new Date()))}>
        {t("today")}
      </Button>
      <Button variant="outline" className="size-9 px-0 sm:size-10" onClick={() => setAnchor(shiftAnchor(view, anchor, 1))} aria-label={t("next")} title={t("next")}>
        <Forward aria-hidden className="size-4" />
      </Button>
    </div>
  );
  const viewSwitcher = (
    <div className="flex rounded-full border border-border bg-surface p-0.5" role="group" aria-label={t("view")}>
      {VIEWS.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => setView(value)}
          className={cn(
            "cursor-pointer glow rounded-full px-3 py-1.5 text-sm font-medium transition",
            view === value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text",
          )}
        >
          {t(`views.${value}`)}
        </button>
      ))}
    </div>
  );
  const viewSelect = (
    <select
      value={view}
      onChange={(event) => setView(event.target.value as CalendarViewMode)}
      aria-label={t("view")}
      title={t("view")}
      className="h-9 cursor-pointer rounded-lg border border-border bg-surface px-2 text-sm font-medium"
    >
      {VIEWS.map((value) => (
        <option key={value} value={value}>
          {t(`views.${value}`)}
        </option>
      ))}
    </select>
  );
  const toggleButton = (on: boolean, toggle: () => void, label: string, Icon: typeof EyeOff, className?: string) => (
    <Button
      variant="outline"
      role={roomy ? undefined : "menuitemcheckbox"}
      aria-pressed={roomy ? on : undefined}
      aria-checked={roomy ? undefined : on}
      onClick={toggle}
      title={label}
      className={cn("h-9 px-3 sm:h-10", on && "bg-surface-2 ring-1 ring-border", className)}
    >
      <Icon aria-hidden className="size-4" />
      {label}
    </Button>
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-4">
        {roomy ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="me-auto font-display text-2xl font-bold">{title}</h1>
              {owner && <ShareButton module="calendar" />}
              {mayEdit && refreshButton}
              {canWrite && (
                <Button onClick={newEventNow}>
                  <Plus aria-hidden className="size-4" />
                  {t("newEvent")}
                </Button>
              )}
            </div>
            <SharedBanner view={instance} />
            <div className="flex flex-wrap items-center gap-2">
              {navButtons}
              {hasRoutineToggle && toggleButton(hideRoutines, () => setHideRoutines(!hideRoutines), t("hideRoutines"), EyeOff)}
              {toggleButton(showTasks, () => setShowTasks(!showTasks), t("showTasks"), ListChecks)}
              <div className="ms-auto">{viewSwitcher}</div>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-1.5">
              <h1 className="min-w-0 flex-1 truncate font-display text-lg font-bold">{title}</h1>
              {navButtons}
              {viewSelect}
              <div ref={menuRef} className="relative">
                <Button variant="outline" className="size-9 px-0" aria-label={t("moreActions")} title={t("moreActions")} aria-expanded={menuOpen} aria-haspopup="menu" onClick={() => setMenuOpen(!menuOpen)}>
                  <MoreVertical aria-hidden className="size-4" />
                </Button>
                {/* Closed, the panel is visually hidden but stays mounted: the share dialog lives inside it. */}
                <div
                  role="menu"
                  className={cn(
                    "flex flex-col gap-1",
                    menuOpen ? "absolute end-0 top-full z-30 mt-1 w-56 rounded-xl border border-border bg-surface p-1.5 shadow-lg" : "sr-only",
                  )}
                >
                  {owner && <div onClick={() => setMenuOpen(false)}><ShareButton module="calendar" /></div>}
                  {menuOpen && (
                    <>
                      {mayEdit && (
                        <Button
                          variant="ghost"
                          role="menuitem"
                          className="justify-start"
                          onClick={() => {
                            setMenuOpen(false);
                            void sync();
                          }}
                          disabled={syncing}
                        >
                          <RefreshCw aria-hidden className={cn("size-4", syncing && "animate-spin")} />
                          {t("sync")}
                        </Button>
                      )}
                      {hasRoutineToggle && toggleButton(hideRoutines, () => setHideRoutines(!hideRoutines), t("hideRoutines"), EyeOff, "justify-start border-0")}
                      {toggleButton(showTasks, () => setShowTasks(!showTasks), t("showTasks"), ListChecks, "justify-start border-0")}
                    </>
                  )}
                </div>
              </div>
            </div>
            <SharedBanner view={instance} />
          </>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
            {t(`errors.${error}`)}
          </p>
        )}
        {owner && state.account?.status === "error" && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-warning-soft px-4 py-2.5 text-sm text-warning">
            <span>{t("syncProblem", { error: state.account.lastError ?? "" })}</span>
            <button type="button" className="cursor-pointer font-medium underline" onClick={() => setReconnect(true)}>
              {t("reconnect")}
            </button>
          </p>
        )}

        {importing ? (
          <Card className="text-muted">{t("importing")}</Card>
        ) : view === "month" ? (
          <MonthView anchor={anchor} events={list} colors={colors} onOpenEvent={openEvent} onNewEvent={(day) => newEvent(day, true)} onOpenDay={openDay} tasks={dueTasks} routineIds={quietIds} />
        ) : view === "agenda" ? (
          <AgendaView from={range.from} events={list} colors={colors} onOpenEvent={openEvent} tasks={dueTasks} />
        ) : (
          <TimeGrid
            key={view}
            from={range.from}
            dayCount={view === "week" ? 7 : 1}
            events={list}
            colors={colors}
            onOpenEvent={openEvent}
            onNewEvent={(start) => newEvent(start, false)}
            routineIds={quietIds}
          />
        )}

        <details className="card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
            {t("calendars")}
            {state.account?.lastSyncAt && (
              <span className="ms-2 font-normal text-muted" suppressHydrationWarning>
                · {t("lastSync", { time: relativeTime(format, new Date(state.account.lastSyncAt), now) })}
              </span>
            )}
          </summary>
          <div className="flex flex-col gap-1 border-t border-border px-4 py-3">
            {state.calendars.map((c) => (
              <label key={c.id} className="flex cursor-pointer items-center gap-2.5 py-1 text-sm">
                <input
                  type="checkbox"
                  checked={c.selected}
                  disabled={!owner}
                  onChange={async (event) => setError(await request("PATCH", `/calendars/${c.id}`, { selected: event.target.checked }))}
                  className="size-4 accent-(--accent)"
                />
                <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: eventColorVar(c.color ? nearestColorId(c.color) : "8") }} />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                {!c.writable && <span className="text-xs text-muted">{t("readOnly")}</span>}
              </label>
            ))}
            {owner && (
              <Button
                variant="ghost"
                className="mt-2 self-start text-danger"
                onClick={async () => {
                  if (window.confirm(t("disconnectConfirm"))) setError(await request("DELETE", "/account"));
                }}
              >
                {t("disconnect")}
              </Button>
            )}
          </div>
        </details>

        {!roomy && canWrite && (
          // Above the bottom tab bar (about 3.5rem plus the home-indicator inset).
          <button
            type="button"
            onClick={newEventNow}
            aria-label={t("newEvent")}
            title={t("newEvent")}
            className="glow fixed end-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 inline-flex size-14 cursor-pointer items-center justify-center rounded-full bg-accent text-accent-fg shadow-lg"
          >
            <Plus aria-hidden className="size-6" />
          </button>
        )}

        {dialog && (
          <EventDialog
            key={dialog.kind === "edit" ? dialog.event.id : `new-${dialog.start.getTime()}`}
            target={dialog}
            calendars={state.calendars}
            calendar={calendar}
            onClose={() => setDialog(null)}
          />
        )}
      </div>
      {/* Phones show only the calendar: Tasks has its own tab in the bottom bar. */}
      {wide && (
        <aside className="flex min-w-0 flex-col gap-3">
          <h2 className="text-lg font-semibold">{tTasks("pageTitle")}</h2>
          {tasks.view.access === "owner" ? null : <SharedBanner view={tasks.view} />}
          <TasksPanel instance={tasks.view} connectHref={tasks.connectHref} />
        </aside>
      )}
    </div>
  );
}
