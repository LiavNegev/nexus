"use client";

import type { CalendarState } from "@panel/core/calendar-store";
import { ChevronLeft, ChevronRight, Plus, RefreshCw } from "lucide-react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { ShareButton } from "@/components/share-button";
import { SharedBanner } from "@/components/shared-banner";
import { Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { canEdit, isOwner, type InstanceView } from "@/lib/instance";
import { TasksPanel } from "../tasks/tasks-panel";
import { useDueTasks } from "../tasks/use-tasks";
import { relativeTime } from "@/lib/format";
import { AgendaView } from "./agenda-view";
import { ConnectPanel } from "./connect-panel";
import { addDays, shiftAnchor, startOfDay, type CalendarViewMode } from "./date-utils";
import { EventDialog, type DialogTarget } from "./event-dialog";
import { MonthView } from "./month-view";
import { TimeGrid } from "./time-grid";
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
  // Phones show the calendar or the tasks, one at a time; wide screens show both.
  const [tab, setTab] = useState<"calendar" | "tasks">("calendar");
  // Due dates are drawn into the calendar only for the viewer's own tasks on their own calendar.
  const dueTasks = useDueTasks(instance.instanceId === null && tasks.view.instanceId === null);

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
    if (view === "month") return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(anchor);
    if (view === "day") return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(anchor);
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).formatRange(range.from, last);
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
  const list = events ?? [];

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex gap-1 rounded-lg border border-border bg-surface p-0.5 lg:hidden" role="group" aria-label={t("tabs.calendar")}>
        {(["calendar", "tasks"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
            className={cn("flex-1 cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition", tab === value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
          >
            {t(`tabs.${value}`)}
          </button>
        ))}
      </div>
      <div className={cn("flex min-w-0 flex-col gap-4", tab === "tasks" && "max-lg:hidden")}>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="me-auto text-2xl font-bold">{title}</h1>
          {owner && <ShareButton module="calendar" />}
          {mayEdit && (
            <Button variant="outline" onClick={sync} disabled={syncing} title={t("sync")} aria-label={t("sync")} className="px-3">
              <RefreshCw aria-hidden className={cn("size-4", syncing && "animate-spin")} />
            </Button>
          )}
          {canWrite && (
            <Button onClick={newEventNow}>
              <Plus aria-hidden className="size-4" />
              {t("newEvent")}
            </Button>
          )}
        </div>

        <SharedBanner view={instance} />

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <Button variant="outline" className="px-2.5" onClick={() => setAnchor(shiftAnchor(view, anchor, -1))} aria-label={t("previous")} title={t("previous")}>
              <Back aria-hidden className="size-4" />
            </Button>
            <Button variant="outline" onClick={() => setAnchor(startOfDay(new Date()))}>
              {t("today")}
            </Button>
            <Button variant="outline" className="px-2.5" onClick={() => setAnchor(shiftAnchor(view, anchor, 1))} aria-label={t("next")} title={t("next")}>
              <Forward aria-hidden className="size-4" />
            </Button>
          </div>
          <div className="ms-auto flex rounded-lg border border-border bg-surface p-0.5" role="group" aria-label={t("view")}>
            {VIEWS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => setView(value)}
                className={cn(
                  "cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition",
                  view === value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text",
                )}
              >
                {t(`views.${value}`)}
              </button>
            ))}
          </div>
        </div>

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
          <MonthView anchor={anchor} events={list} colors={colors} onOpenEvent={openEvent} onNewEvent={(day) => newEvent(day, true)} onOpenDay={openDay} tasks={dueTasks} />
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
          />
        )}

        <details className="rounded-xl border border-border bg-surface">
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
                  disabled={!mayEdit}
                  onChange={async (event) => setError(await request("PATCH", `/calendars/${c.id}`, { selected: event.target.checked }))}
                  className="size-4 accent-(--accent)"
                />
                <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: c.color ?? "var(--muted)" }} />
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
      <aside className={cn("flex min-w-0 flex-col gap-3", tab === "calendar" && "max-lg:hidden")}>
        <h2 className="text-lg font-semibold">{tTasks("pageTitle")}</h2>
        {tasks.view.access === "owner" ? null : <SharedBanner view={tasks.view} />}
        <TasksPanel instance={tasks.view} connectHref={tasks.connectHref} />
      </aside>
    </div>
  );
}
