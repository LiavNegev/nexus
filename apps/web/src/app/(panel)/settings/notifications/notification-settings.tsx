"use client";

import { MEALS } from "@panel/core/nutrition";
import { CALENDAR_LEADS, DEFAULT_NOTIFICATION_PREFS, TASK_LEADS, type NotificationType } from "@panel/core/preferences";
import type { SourceReason } from "@panel/core/preferences-store";
import type { MealSlot } from "@panel/db/schema";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useId, type ReactNode, type SelectHTMLAttributes } from "react";
import { Card, Switch } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { NotificationSettingsView } from "@/lib/preferences-api";
import { SaveStatus } from "../save-status";
import { useSaved } from "../use-saved";
import { BrowserPush } from "./browser-push";

const fieldClass = "h-10 rounded-lg border border-border bg-surface px-2 text-sm disabled:opacity-60";
/** Offered when a meal without a time of its own is switched on. */
const SNACK_TIME = "17:00";
/** Where a missing source is connected. */
const CONNECT: Partial<Record<SourceReason, string>> = { google_not_connected: "/calendar", printer_not_connected: "/printer" };

function Select({ label, options, ...props }: { label: string; options: { value: number; label: string }[] } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      {label}
      <select className={fieldClass} {...props}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function TimeField({ label, labelledBy, value, onChange, disabled }: { label?: string; labelledBy?: string; value: string; onChange: (time: string) => void; disabled?: boolean }) {
  return (
    <input
      type="time"
      aria-label={label}
      aria-labelledby={labelledBy}
      className={cn(fieldClass, "font-mono tabular-nums")}
      value={value}
      disabled={disabled}
      // An emptied field has no time to save; the old one stays.
      onChange={(event) => event.target.value && onChange(event.target.value.slice(0, 5))}
    />
  );
}

export function NotificationSettings({ initial }: { initial: NotificationSettingsView }) {
  const t = useTranslations("settings.notifications");
  const tMeals = useTranslations("nutrition.meals");
  const { value: prefs, save, status } = useSaved("/api/v1/me/notifications", initial.prefs);
  const ids = useId();
  const masterId = `${ids}-master`;

  /** One type: its switch, and its own settings under it while it is on. */
  const type = (key: NotificationType, details?: ReactNode) => {
    const { available, reason } = initial.sources[key];
    const on = available && prefs[key].enabled;
    const id = `${ids}-${key}`;
    const connect = reason ? CONNECT[reason] : undefined;
    return (
      <div className="flex flex-col gap-3 px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 id={id} className={cn("font-semibold", !available && "text-muted")}>
              {t(`types.${key}.title`)}
            </h3>
            <p className="mt-0.5 text-sm text-muted">{t(`types.${key}.text`)}</p>
            {reason && (
              <p className="mt-1.5 text-sm">
                {t(`reasons.${reason}`)}{" "}
                {connect && (
                  <Link href={connect} className="font-medium text-accent-ink underline underline-offset-2">
                    {t(`connect.${reason}`)}
                  </Link>
                )}
              </p>
            )}
          </div>
          <Switch checked={on} disabled={!available || !prefs.enabled} labelledBy={id} onChange={(enabled) => save({ ...prefs, [key]: { ...prefs[key], enabled } })} />
        </div>
        {on && prefs.enabled && details}
      </div>
    );
  };
  const group = (title: string, children: ReactNode) => (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <Card className="flex flex-col divide-y divide-border p-0">{children}</Card>
    </section>
  );

  const setMeal = (meal: MealSlot, time: string | null) => save({ ...prefs, meals: { ...prefs.meals, times: { ...prefs.meals.times, [meal]: time } } });

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id={masterId} className="font-semibold">
            {t("master.title")}
          </h2>
          <p className="mt-0.5 text-sm text-muted">{prefs.enabled ? t("master.on") : t("master.off")}</p>
        </div>
        <Switch checked={prefs.enabled} labelledBy={masterId} onChange={(enabled) => save({ ...prefs, enabled })} />
      </Card>
      <SaveStatus status={status} />

      <BrowserPush publicKey={initial.webPushKey} active={initial.webPushActive} paused={!prefs.enabled} />

      {group(
        t("groups.reminders"),
        <>
          {type(
            "meals",
            <ul className="flex flex-col gap-1">
              {MEALS.map((meal) => {
                const id = `${ids}-meal-${meal}`;
                const time = prefs.meals.times[meal];
                return (
                  <li key={meal} className="flex min-h-11 items-center gap-3 text-sm">
                    <span id={id} className={cn("flex-1", time === null && "text-muted")}>
                      {tMeals(meal)}
                    </span>
                    {time !== null && <TimeField labelledBy={id} value={time} onChange={(next) => setMeal(meal, next)} />}
                    <Switch checked={time !== null} labelledBy={id} onChange={(on) => setMeal(meal, on ? (DEFAULT_NOTIFICATION_PREFS.meals.times[meal] ?? SNACK_TIME) : null)} />
                  </li>
                );
              })}
            </ul>,
          )}
          {type(
            "calendar",
            <Select
              label={t("when")}
              value={prefs.calendar.leadMinutes}
              onChange={(event) => save({ ...prefs, calendar: { ...prefs.calendar, leadMinutes: Number(event.target.value) } })}
              options={CALENDAR_LEADS.map((minutes) => ({ value: minutes, label: t("eventLead", { minutes }) }))}
            />,
          )}
          {type(
            "tasks",
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <Select
                  label={t("when")}
                  value={prefs.tasks.daysBefore}
                  onChange={(event) => save({ ...prefs, tasks: { ...prefs.tasks, daysBefore: Number(event.target.value) } })}
                  options={TASK_LEADS.map((days) => ({ value: days, label: t("taskLead", { days }) }))}
                />
                <TimeField label={t("taskTime")} value={prefs.tasks.time} onChange={(time) => save({ ...prefs, tasks: { ...prefs.tasks, time } })} />
              </div>
              <p className="text-sm text-muted">{t("taskNote")}</p>
            </div>,
          )}
        </>,
      )}
      {group(
        t("groups.server"),
        <>
          {type("serverContainers")}
          {type("serverDisk")}
        </>,
      )}
      {group(
        t("groups.printer"),
        <>
          {type("printerFinished")}
          {type("printerFailed")}
        </>,
      )}
    </div>
  );
}
