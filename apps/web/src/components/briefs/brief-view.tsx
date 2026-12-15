"use client";

import { useTimeFormat } from "@/components/display-prefs";
import type { Brief, BriefFigure, BriefItem } from "@panel/core/briefs/types";
import { RESOURCE_HIGH_PCT } from "@panel/core/briefs/types";
import type { EventView } from "@panel/core/calendar-store";
import { getModule } from "@panel/core/modules";
import { Check, ChevronRight, CircleAlert, Eye, EyeOff, RotateCw } from "lucide-react";
import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { ModuleIcon } from "@/components/module-icon";
import { useEventTitle } from "@/lib/event-title";
import { Button, Led, type LedTone } from "@/components/ui";
import { ProgressBar } from "./progress-bar";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import { Money, useMoney } from "@/lib/money";
import { formatDuration, metaKind } from "./format";

type T = ReturnType<typeof useTranslations>;

export interface BriefViewProps {
  module: string;
  /** The instance's own name; null = the module's translated name. */
  title?: string | null;
  sharedBy?: { id: string; name: string } | null;
  /** null while loading (or when it failed and there is nothing to show). */
  brief: Brief | null;
  failed: boolean;
  onRetry: () => void;
  className?: string;
}

const LED: Record<Brief["status"], LedTone> = { ok: "ok", warning: "warning", error: "danger", not_configured: "off" };

/** Calendar and tasks are the main cards of the home page; everything else is a compact KPI card. */
const MAIN_MODULES = new Set(["calendar", "tasks"]);

/**
 * One module's brief as a card on the home page. It only draws; useBrief decides when to ask
 * for data. The status is a dot in the header; text appears only when something is wrong.
 */
export function BriefView({ module, title, sharedBy, brief, failed, onRetry, className }: BriefViewProps) {
  const t = useTranslations("briefs");
  const tRoot = useTranslations();
  const info = getModule(module);
  const name = title || tRoot(`modules.${module}.name`);
  const href = brief?.href ?? info?.href ?? "/";
  const main = MAIN_MODULES.has(module);

  return (
    <section aria-label={name} aria-busy={!brief && !failed} className={cn("glow card flex h-full min-w-0 flex-col gap-3", main ? "p-5" : "p-4", className)}>
      <header className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* The status dot sits on the icon's corner, so narrow cards keep their width for the title. */}
          <span className="relative shrink-0 rounded-lg bg-surface-2 p-1.5 text-muted">
            {info && <ModuleIcon name={info.icon} className="size-4" />}
            {brief && brief.status !== "not_configured" && <StatusDot brief={brief} failed={failed} t={t} />}
          </span>
          <div className="min-w-0">
            {/* The title is a link too: on phones the small cards drop the chevron to give the title room. */}
            <h3 title={name} className="type-card-title truncate">
              <Link href={href} className="hover:underline">
                {name}
              </Link>
            </h3>
            {sharedBy && <p className="truncate text-xs text-muted">{t("sharedBy", { name: sharedBy.name })}</p>}
          </div>
        </div>
        <Link href={href} className={cn("glow -me-1 shrink-0 items-center rounded-md p-1 text-muted hover:text-text", main ? "inline-flex" : "hidden sm:inline-flex")} title={t("open")}>
          <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
          <span className="sr-only">{t("openModule", { module: name })}</span>
        </Link>
      </header>

      {!brief && !failed && <Skeleton label={t("loading")} />}
      {!brief && failed && <LoadError t={t} onRetry={onRetry} />}
      {brief && brief.status === "not_configured" && <NotConfigured t={t} brief={brief} sharedBy={sharedBy ?? null} />}
      {brief && brief.status !== "not_configured" && <Problem brief={brief} failed={failed} onRetry={onRetry} t={t} />}
      {brief && brief.status !== "not_configured" && <Body module={module} brief={brief} t={t} />}
    </section>
  );
}

/** Status as a dot; "Updated X ago" is its tooltip and screen-reader text, not a line on every card. */
function StatusDot({ brief, failed, t }: { brief: Brief; failed: boolean; t: T }) {
  const format = useFormatter();
  const text = brief.updatedAt ? t("updated", { time: relativeTime(format, new Date(brief.updatedAt), new Date()) }) : t("neverUpdated");
  return (
    <span title={text} className="absolute -end-0.5 -top-0.5 inline-flex rounded-full ring-2 ring-surface">
      <Led tone={failed ? "warning" : LED[brief.status]} />
      <span className="sr-only">{text}</span>
    </span>
  );
}

function Skeleton({ label }: { label: string }) {
  return (
    <div role="status" className="flex animate-pulse flex-col gap-2.5 py-1">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="h-6 w-1/3 rounded bg-surface-2" />
      <div aria-hidden className="h-3.5 w-full rounded bg-surface-2" />
      <div aria-hidden className="h-3.5 w-2/3 rounded bg-surface-2" />
    </div>
  );
}

function LoadError({ t, onRetry }: { t: T; onRetry: () => void }) {
  // An icon and a way out, not only red text (same pattern as the tasks panel).
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2.5 text-sm text-text">
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
      <p className="min-w-0 flex-1">{t("loadFailed")}</p>
      <Button type="button" variant="outline" className="h-8 shrink-0 px-3 text-xs" onClick={onRetry}>
        <RotateCw aria-hidden className="size-3.5" />
        {t("retry")}
      </Button>
    </div>
  );
}

function NotConfigured({ t, brief, sharedBy }: { t: T; brief: Brief; sharedBy: { name: string } | null }) {
  // Connecting an account is the owner's job: someone a module is shared with only reads a note.
  // Tasks share the Google connection of the calendar page.
  const setupHref = brief.module === "tasks" ? "/calendar" : brief.href;
  return (
    <div className="flex flex-1 flex-col items-start justify-center gap-3">
      <p className="text-sm text-muted">{sharedBy ? t("notConnectedShared", { name: sharedBy.name }) : t("notConnected")}</p>
      {!sharedBy && (
        <Link href={setupHref} className="glow primary-glow inline-flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg transition hover:bg-accent-hover">
          {t("setUp")}
        </Link>
      )}
    </div>
  );
}

/** One line, only when something is wrong: icon, what happened, and a way out when retrying helps. */
function Problem({ brief, failed, onRetry, t }: { brief: Brief; failed: boolean; onRetry: () => void; t: T }) {
  if (brief.status === "ok" && !failed) return null;
  const reason = brief.reason ? (t.has(`reasons.${brief.reason}`) ? t(`reasons.${brief.reason}`) : brief.reason) : null;
  const text = failed ? t("refreshFailed") : (reason ?? t(`status.${brief.status}`));
  const canRetry = failed || brief.status === "error";
  return (
    <div role={brief.status === "error" || failed ? "alert" : "status"} className="flex items-start gap-2 text-xs text-text">
      <CircleAlert aria-hidden className={cn("mt-0.5 size-3.5 shrink-0", brief.status === "error" || failed ? "text-danger" : "text-warning")} />
      <p className="min-w-0 flex-1">{text}</p>
      {canRetry && (
        <button type="button" onClick={onRetry} className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-muted underline-offset-4 hover:text-text hover:underline">
          <RotateCw aria-hidden className="size-3" />
          {t("retry")}
        </button>
      )}
    </div>
  );
}

// ---- bodies ----

function Body({ module, brief, t }: { module: string; brief: Brief; t: T }) {
  switch (module) {
    case "calendar":
      return <CalendarBody brief={brief} t={t} />;
    case "tasks":
      return <TasksBody brief={brief} t={t} />;
    case "server":
      return <ServerBody brief={brief} t={t} />;
    case "nutrition":
      return <NutritionBody brief={brief} t={t} />;
    case "printer":
      return <PrinterBody brief={brief} t={t} />;
    default:
      return <GenericBody brief={brief} t={t} />;
  }
}

function figureLabel(t: T, module: string, key: string) {
  return t(`${module}.figures.${key}`);
}

/** A number with its unit. Money goes through lib/money.tsx only. */
function FigureValue({ figure, className }: { figure: BriefFigure; className?: string }) {
  const locale = useLocale();
  const money = useMoney("whole");
  const t = useTranslations("briefs");
  if (figure.value === null) return <span className={cn("font-mono tabular-nums text-muted", className)}>—</span>;
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  switch (figure.unit) {
    case "money":
      return <Money value={money(figure.value, figure.currency)} className={className} />;
    case "percent":
      return <span className={cn("font-mono tabular-nums", className)}>{n.format(figure.value)}%</span>;
    case "duration_s":
      return <span className={cn("font-mono tabular-nums", className)}>{formatDuration(locale, figure.value)}</span>;
    case "kcal":
      return (
        <span className={className}>
          <span className="font-mono tabular-nums">{n.format(figure.value)}</span> <span className="text-sm font-normal text-muted">{t("units.kcal")}</span>
        </span>
      );
    default:
      return <span className={cn("font-mono tabular-nums", className)}>{n.format(figure.value)}</span>;
  }
}

/** Shared by the figures row and the meters: a bar for figures that have a limit or goal. */
function barTone(figure: BriefFigure): "default" | "warning" {
  return figure.unit === "percent" && figure.value !== null && figure.value > RESOURCE_HIGH_PCT ? "warning" : "default";
}

function GenericBody({ brief, t }: { brief: Brief; t: T }) {
  const { module } = brief;
  // Finances: amounts stay blurred until tapped, and are not remembered (state resets on every load).
  const [revealed, setRevealed] = useState(false);
  const hidden = brief.private && !revealed;
  // Inside the reveal button only phrasing content is allowed, so spans there and a real list elsewhere.
  const Group = brief.private ? "span" : "dl";
  const Cell = brief.private ? "span" : "div";
  const Label = brief.private ? "span" : "dt";
  const Value = brief.private ? "span" : "dd";
  const figures = (
    <Group className="flex flex-col gap-2">
      {brief.figures.map((f, index) => (
        <Cell key={f.key} className="block min-w-0">
          <Label className="block truncate text-xs text-muted">{figureLabel(t, module, f.key)}</Label>
          <Value className={cn("block", index === 0 ? "type-kpi" : "text-base font-semibold")}>
            {hidden ? (
              <>
                <span aria-hidden className="inline-block blur-sm select-none">
                  <FigureValue figure={{ ...f, value: f.value === null ? null : 8888 }} />
                </span>
                <span className="sr-only">{t("private.hidden")}</span>
              </>
            ) : (
              <FigureValue figure={f} />
            )}
          </Value>
        </Cell>
      ))}
    </Group>
  );
  return (
    <div className="flex flex-col gap-3">
      {brief.private ? (
        // A real button: keyboard and screen-reader friendly, pressed = amounts shown.
        <button
          type="button"
          aria-pressed={revealed}
          onClick={() => setRevealed((v) => !v)}
          title={t(hidden ? "private.show" : "private.hide")}
          className="glow flex cursor-pointer items-start justify-between gap-3 rounded-lg text-start"
        >
          {figures}
          <span className="mt-1 shrink-0 text-muted">
            {hidden ? <Eye aria-hidden className="size-4" /> : <EyeOff aria-hidden className="size-4" />}
            <span className="sr-only">{t(hidden ? "private.show" : "private.hide")}</span>
          </span>
        </button>
      ) : (
        brief.figures.length > 0 && figures
      )}
      <Items items={brief.items} more={brief.more} empty={emptyText(brief, t)} />
    </div>
  );
}

function emptyText(brief: Brief, t: T): string | null {
  if (brief.items.length > 0) return null;
  if (brief.module === "tasks") return t("tasks.empty");
  if (brief.module === "shopping") return t("shopping.empty");
  return null;
}

function Items({ items, more, empty }: { items: BriefItem[]; more: number; empty: string | null }) {
  const t = useTranslations("briefs");
  const locale = useLocale();
  const time = useTimeFormat();
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  if (items.length === 0) return empty ? <p className="text-sm text-muted">{empty}</p> : null;
  return (
    <div>
      <ul className="flex flex-col gap-1.5">
        {items.map((item, i) => {
          const kind = item.meta ? metaKind(item.meta) : null;
          return (
            <li key={`${i}-${item.text}`} className="flex items-baseline justify-between gap-3 text-sm">
              {/* User data: dir=auto so a Hebrew title in an English page (or the reverse) lays out right. */}
              <span dir="auto" className="min-w-0 truncate font-medium">
                {item.text}
              </span>
              {item.meta && (
                <span className={cn("shrink-0 text-xs", item.tone === "danger" ? "text-danger" : item.tone === "warning" ? "text-warning" : "text-muted", kind !== "text" && "font-mono tabular-nums")}>
                  {kind === "time" ? time.format(new Date(item.meta)) : kind === "date" ? date.format(new Date(`${item.meta}T00:00:00`)) : item.meta}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {more > 0 && <p className="mt-1.5 text-xs text-muted">{t("more", { count: more })}</p>}
    </div>
  );
}

function CalendarBody({ brief, t }: { brief: Brief; t: T }) {
  const time = useTimeFormat();
  const eventTitle = useEventTitle();
  const detail = (brief.detail ?? {}) as { today?: EventView[]; tomorrow?: EventView[] };
  const groups = [
    { label: t("calendar.today"), events: detail.today ?? [] },
    { label: t("calendar.tomorrow"), events: detail.tomorrow ?? [] },
  ].filter((g) => g.events.length > 0);
  const today = brief.figures.find((f) => f.key === "today")?.value ?? detail.today?.length ?? 0;
  if (groups.length === 0) return <p className="text-sm text-muted">{t("calendar.empty")}</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline gap-2">
        <span className="type-kpi font-mono tabular-nums">{today}</span>
        <span className="text-xs text-muted">{figureLabel(t, "calendar", "today")}</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
      {groups.map((group) => (
        <div key={group.label} className="min-w-0">
          <h4 className="mb-1.5 text-sm font-semibold">{group.label}</h4>
          <ul className="flex flex-col gap-1.5">
            {group.events.slice(0, 4).map((event) => (
              <li key={event.id} className="flex gap-3 text-sm">
                <span className={cn("w-14 shrink-0 text-muted", !event.allDay && "font-mono tabular-nums")}>{event.allDay ? t("calendar.allDay") : time.format(new Date(event.start))}</span>
                <span dir="auto" className="min-w-0 truncate font-medium">
                  {event.title ? eventTitle(event.title) : "—"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      </div>
    </div>
  );
}

function TasksBody({ brief, t }: { brief: Brief; t: T }) {
  const due = brief.figures.find((f) => f.key === "dueToday")?.value ?? 0;
  const overdue = brief.figures.find((f) => f.key === "overdue")?.value ?? 0;
  // Nothing due and nothing late: a friendly empty state instead of two zeros.
  if (due === 0 && overdue === 0 && brief.items.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-start justify-center gap-1 py-2">
        <Check aria-hidden className="size-6 text-success" />
        <p className="text-sm text-muted">{t("tasks.empty")}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <dl className="flex items-end gap-6">
        <div>
          <dd className="type-kpi font-mono tabular-nums">{due}</dd>
          <dt className="text-xs text-muted">{figureLabel(t, "tasks", "dueToday")}</dt>
        </div>
        <div>
          <dd className={cn("type-kpi font-mono tabular-nums", overdue > 0 && "text-danger")}>{overdue}</dd>
          <dt className="text-xs text-muted">{figureLabel(t, "tasks", "overdue")}</dt>
        </div>
      </dl>
      <Items items={brief.items} more={brief.more} empty={null} />
    </div>
  );
}

function Meter({ label, figure }: { label: string; figure: BriefFigure }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-muted">{label}</span>
        <FigureValue figure={figure} className="font-medium" />
      </div>
      <ProgressBar value={figure.value} tone={barTone(figure)} label={label} className="mt-1" />
    </div>
  );
}

function ServerBody({ brief, t }: { brief: Brief; t: T }) {
  const containers = (brief.detail as { containers?: { running: number; stopped: number } | null } | null)?.containers ?? null;
  const meters = brief.figures.filter((f) => f.max);
  const [cpu, ram, ...rest] = meters;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid grid-cols-2 gap-3">
        {[cpu, ram].map(
          (f) =>
            f && (
              <div key={f.key} className="min-w-0">
                <FigureValue figure={f} className="type-kpi" />
                <p className="text-xs text-muted">{figureLabel(t, "server", f.key)}</p>
                <ProgressBar value={f.value} tone={barTone(f)} label={figureLabel(t, "server", f.key)} className="mt-1" />
              </div>
            ),
        )}
      </div>
      {rest.map((f) => (
        <Meter key={f.key} label={figureLabel(t, "server", f.key)} figure={f} />
      ))}
      <p className="text-xs text-muted">{containers ? t("server.containers", { running: containers.running, stopped: containers.stopped }) : t("server.dockerDown")}</p>
    </div>
  );
}

function NutritionBody({ brief, t }: { brief: Brief; t: T }) {
  const locale = useLocale();
  const calories = brief.figures.find((f) => f.key === "calories");
  const goal = calories?.max ?? null;
  const logged = new Set((brief.detail as { meals?: string[] } | null)?.meals ?? []);
  return (
    <div className="flex flex-col gap-3">
      {calories && (
        <div>
          <FigureValue figure={calories} className="type-kpi" />
          {goal ? (
            <>
              <ProgressBar value={calories.value === null ? null : (calories.value / goal) * 100} label={figureLabel(t, "nutrition", "calories")} className="mt-1" />
              <p className="mt-0.5 text-xs text-muted">{t("nutrition.ofGoal", { goal: new Intl.NumberFormat(locale).format(goal) })}</p>
            </>
          ) : (
            <p className="text-xs text-muted">{t("nutrition.noGoal")}</p>
          )}
        </div>
      )}
      <ul aria-label={logged.size ? t("nutrition.mealsLogged") : t("nutrition.noMeals")} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {(["breakfast", "lunch", "dinner", "snack"] as const).map((meal) => (
          <li key={meal} className={cn("flex items-center gap-1", logged.has(meal) ? "font-medium text-text" : "text-muted")}>
            {logged.has(meal) ? <Check aria-hidden className="size-3.5" /> : <span aria-hidden className="inline-block size-3.5" />}
            {t(`nutrition.meals.${meal}`)}
            {/* The check mark is visual only: say it in words for screen readers. */}
            <span className="sr-only">{logged.has(meal) ? t("nutrition.logged") : t("nutrition.notLogged")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PrinterBody({ brief, t }: { brief: Brief; t: T }) {
  const locale = useLocale();
  const d = (brief.detail ?? {}) as { state?: string; jobName?: string | null; progressPct?: number | null; remainingS?: number | null };
  const state = d.state ?? "unknown";
  const active = state === "printing" || state === "preparing" || state === "paused";
  if (!active) return <p className="text-lg font-semibold">{state === "idle" ? t("printer.idle") : t(`printer.states.${state}`)}</p>;
  const progress = brief.figures.find((f) => f.key === "progress");
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Led tone={state === "printing" ? "live" : "warning"} working={state === "printing"} />
        {t(`printer.states.${state}`)}
      </p>
      {d.jobName && (
        <p dir="auto" className="truncate text-lg font-semibold">
          {d.jobName}
        </p>
      )}
      {progress && <ProgressBar value={d.progressPct ?? null} tone="live" label={figureLabel(t, "printer", "progress")} />}
      <p className="flex items-baseline justify-between text-sm text-muted">
        {progress && <FigureValue figure={progress} className="text-text" />}
        {d.remainingS != null && (
          <span>
            <span className="font-mono tabular-nums text-text">{formatDuration(locale, d.remainingS)}</span> {t("printer.remainingLabel")}
          </span>
        )}
      </p>
    </div>
  );
}

