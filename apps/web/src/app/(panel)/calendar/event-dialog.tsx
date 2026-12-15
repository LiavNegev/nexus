"use client";

import type { CalendarView } from "@panel/core/calendar-store";
import { displayEventTitle } from "@panel/core/calendar-display";
import { ExternalLink, Repeat } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { addDays, combine, parseDateString, toDateString, toTimeString } from "./date-utils";
import { EVENT_COLORS, eventColorVar } from "./event-colors";
import type { Calendar, CalendarError, CalendarEvent } from "./use-calendar";

export type DialogTarget = { kind: "new"; start: Date; allDay: boolean } | { kind: "edit"; event: CalendarEvent };

const fieldClass = "h-10 rounded-lg border border-border bg-surface px-2 text-sm disabled:opacity-60";

export function EventDialog({
  target,
  calendars,
  calendar,
  onClose,
}: {
  target: DialogTarget;
  calendars: CalendarView[];
  calendar: Calendar;
  onClose: () => void;
}) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const editing = target.kind === "edit" ? target.event : null;
  const writableCalendars = calendars.filter((c) => c.writable);
  const ownCalendar = editing ? calendars.find((c) => c.id === editing.calendarId) : undefined;
  const readOnly = editing ? !ownCalendar?.writable : writableCalendars.length === 0;

  const initialStart = editing ? editing.start : target.kind === "new" ? target.start : new Date();
  // The form shows the last day of an all-day event; storage uses the day after it.
  const initialEnd = editing ? (editing.allDay ? addDays(editing.end, -1) : editing.end) : new Date(initialStart.getTime() + 60 * 60 * 1000);

  const [allDay, setAllDay] = useState(editing ? editing.allDay : target.kind === "new" && target.allDay);
  const [scope, setScope] = useState<"this" | "all">("this");
  // null = no color of its own: the event shows in its calendar's color.
  const [colorId, setColorId] = useState<string | null>(editing?.colorId ?? null);
  const [error, setError] = useState<CalendarError | "dates" | null>(null);
  const [busy, setBusy] = useState(false);
  const opened = useRef(false);
  const wholeSeries = editing?.recurring === true && scope === "all";

  const attach = (element: HTMLDialogElement | null) => {
    if (element && !opened.current) {
      opened.current = true;
      element.showModal();
    }
  };

  const finish = async (run: Promise<CalendarError | null>) => {
    setBusy(true);
    const result = await run;
    setBusy(false);
    if (result) setError(result);
    else onClose();
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "");
    // Dates are disabled (and so absent from the form) when editing a whole series.
    const startDate = value("startDate") || toDateString(initialStart);
    const endDate = value("endDate") || toDateString(initialEnd);

    let start: string;
    let end: string;
    if (allDay) {
      start = startDate;
      end = toDateString(addDays(parseDateString(endDate), 1));
      if (end <= start) return setError("dates");
    } else {
      const startAt = combine(startDate, value("startTime") || toTimeString(initialStart));
      const endAt = combine(endDate, value("endTime") || toTimeString(initialEnd));
      if (endAt <= startAt) return setError("dates");
      start = startAt.toISOString();
      end = endAt.toISOString();
    }

    const body = {
      title: value("title"),
      location: value("location") || null,
      description: value("description") || null,
      allDay,
      start,
      end,
    };
    void finish(
      editing
        ? calendar.request("PATCH", `/events/${editing.id}`, { ...body, colorId, scope })
        : calendar.request("POST", "/events", {
            ...body,
            calendarId: value("calendarId"),
            recurrence: value("recurrence"),
            ...(colorId ? { colorId } : {}),
          }),
    );
  };

  const remove = () => {
    if (editing && window.confirm(t("deleteConfirm"))) void finish(calendar.request("DELETE", `/events/${editing.id}?scope=${scope}`));
  };

  return (
    <dialog
      ref={attach}
      onClose={onClose}
      className="m-auto max-h-[92dvh] w-[min(94vw,30rem)] overflow-y-auto card p-5 text-text backdrop:bg-black/50"
    >
      <h2 className="mb-4 text-lg font-semibold">{t(editing ? (readOnly ? "eventDetails" : "editEvent") : "newEvent")}</h2>
      <form method="post" onSubmit={save} className="flex flex-col gap-4">
        <Field label={t("title")}>
          <Input name="title" // Read-only view shows the tidied title; an editable one keeps the raw text so saving never rewrites it.
            defaultValue={editing ? (readOnly ? displayEventTitle(editing.title, locale) : editing.title) : ""} required maxLength={300} disabled={readOnly} autoFocus={!editing} />
        </Field>

        {editing ? (
          ownCalendar && <p className="-mt-2 text-sm text-muted">{ownCalendar.name}</p>
        ) : (
          <Field label={t("calendar")}>
            <select name="calendarId" className={fieldClass} defaultValue={writableCalendars.find((c) => c.isPrimary)?.id ?? writableCalendars[0]?.id}>
              {writableCalendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        {/* Chips no longer carry a repeat icon; the dialog is where a repeating event says so. */}
        {editing?.recurring && readOnly && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <Repeat aria-hidden className="size-4" />
            {t("repeats")}
          </p>
        )}
        {editing?.recurring && !readOnly && (
          <fieldset className="flex flex-col gap-1.5 text-sm">
            <legend className="mb-1.5 font-medium">{t("recurringScope")}</legend>
            {(["this", "all"] as const).map((value) => (
              <label key={value} className="flex cursor-pointer items-center gap-2">
                <input type="radio" name="scope" checked={scope === value} onChange={() => setScope(value)} className="accent-(--accent)" />
                {t(value === "this" ? "scopeThis" : "scopeAll")}
              </label>
            ))}
            {wholeSeries && <p className="text-xs text-muted">{t("scopeAllHint")}</p>}
          </fieldset>
        )}

        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={allDay}
            onChange={(event) => setAllDay(event.target.checked)}
            disabled={readOnly || wholeSeries}
            className="size-4 accent-(--accent)"
          />
          {t("allDay")}
        </label>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t("start")}>
            <input type="date" name="startDate" defaultValue={toDateString(initialStart)} required disabled={readOnly || wholeSeries} className={fieldClass} />
            {!allDay && (
              <input type="time" name="startTime" defaultValue={toTimeString(initialStart)} required disabled={readOnly || wholeSeries} className={fieldClass} />
            )}
          </Field>
          <Field label={t("end")}>
            <input type="date" name="endDate" defaultValue={toDateString(initialEnd)} required disabled={readOnly || wholeSeries} className={fieldClass} />
            {!allDay && (
              <input type="time" name="endTime" defaultValue={toTimeString(initialEnd)} required disabled={readOnly || wholeSeries} className={fieldClass} />
            )}
          </Field>
        </div>

        {!editing && (
          <Field label={t("repeat")}>
            <select name="recurrence" defaultValue="none" className={fieldClass}>
              {(["none", "daily", "weekly", "monthly", "yearly"] as const).map((value) => (
                <option key={value} value={value}>
                  {t(`recurrence.${value}`)}
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="flex flex-col gap-1.5 text-sm font-medium">
          {t("color")}
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("color")}>
            <button
              type="button"
              role="radio"
              aria-checked={colorId === null}
              disabled={readOnly}
              onClick={() => setColorId(null)}
              className={cn(
                "h-7 cursor-pointer rounded-full border border-border px-3 text-xs font-medium transition disabled:cursor-default disabled:opacity-60",
                colorId === null ? "bg-accent-soft text-accent-soft-fg ring-2 ring-accent" : "hover:bg-surface-2",
              )}
            >
              {t("colorDefault")}
            </button>
            {EVENT_COLORS.map((color) => (
              <button
                key={color.id}
                type="button"
                role="radio"
                aria-checked={colorId === color.id}
                aria-label={t(`colors.${color.key}`)}
                title={t(`colors.${color.key}`)}
                disabled={readOnly}
                onClick={() => setColorId(color.id)}
                style={{ backgroundColor: eventColorVar(color.id) }}
                className={cn(
                  "size-7 cursor-pointer rounded-full transition disabled:cursor-default",
                  colorId === color.id ? "ring-2 ring-text ring-offset-2 ring-offset-surface" : "hover:scale-110",
                )}
              />
            ))}
          </div>
        </div>

        <Field label={t("location")}>
          <Input name="location" defaultValue={editing?.location ?? ""} maxLength={500} disabled={readOnly} />
        </Field>
        <Field label={t("description")}>
          <textarea
            name="description"
            defaultValue={editing?.description ?? ""}
            maxLength={5000}
            rows={3}
            disabled={readOnly}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-sm disabled:opacity-60"
          />
        </Field>

        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t(`errors.${error}`)}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {editing && !readOnly && (
            <Button type="button" variant="ghost" className="text-danger" disabled={busy} onClick={remove}>
              {t("delete")}
            </Button>
          )}
          {editing?.htmlLink && (
            <a
              href={editing.htmlLink}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm text-muted hover:text-text"
            >
              <ExternalLink aria-hidden className="size-3.5" />
              {t("openInGoogle")}
            </a>
          )}
          <div className="flex-1" />
          <Button type="button" variant="outline" onClick={onClose}>
            {t(readOnly ? "close" : "cancel")}
          </Button>
          {!readOnly && (
            <Button type="submit" disabled={busy}>
              {t("save")}
            </Button>
          )}
        </div>
      </form>
    </dialog>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}
