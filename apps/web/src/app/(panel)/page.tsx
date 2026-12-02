import { listInstances } from "@panel/core/authz";
import { getCalendarState, listEventsInRange, type EventView } from "@panel/core/calendar-store";
import { getModule, modules } from "@panel/core/modules";
import { countUnread } from "@panel/core/notifications";
import { getShoppingData } from "@panel/core/shopping-store";
import { listSpaces } from "@panel/core/spaces/store";
import { getDb, schema } from "@panel/db";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { ModuleIcon } from "@/components/module-icon";
import { Card, StatusBadge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import { requireUser } from "@/lib/session";

// The worker reports every minute; three missed beats means something is wrong.
const WORKER_STALE_MS = 3 * 60 * 1000;
const MAX_UPCOMING = 6;

const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export default async function DashboardPage() {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();
  // The server runs in the home's time zone (TZ), so "today" here is the user's today.
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const dayAfter = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);

  const [t, format, locale, unread, [heartbeat], shopping, calendarState, upcoming, instances, mySpaces] = await Promise.all([
    getTranslations(),
    getFormatter(),
    getLocale(),
    countUnread(db, user.id),
    db.select().from(schema.systemState).where(eq(schema.systemState.key, "worker.heartbeat")).limit(1),
    getShoppingData(db, user.id),
    getCalendarState(db, user.id),
    listEventsInRange(db, user.id, today, dayAfter),
    listInstances(db, user.id),
    listSpaces(db, user.id),
  ]);
  const shared = instances.shared.filter((i) => getModule(i.module));
  // System modules (server, apps) are admin-only.
  const visibleModules = modules.filter((m) => m.kind === "shareable" || user.role === "admin");
  const onList = shopping.items.filter((item) => item.state !== "off").length;
  const dueCount = shopping.items.filter((item) => item.isDue).length;

  const lastSeen = heartbeat?.updatedAt;
  const workerHealthy = lastSeen !== undefined && now.getTime() - lastSeen.getTime() < WORKER_STALE_MS;
  const workerText = !lastSeen
    ? t("dashboard.workerNever")
    : t(workerHealthy ? "dashboard.workerOk" : "dashboard.workerStale", {
        time: relativeTime(format, lastSeen, now),
      });

  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  // An all-day event belongs to the days in its date range; a timed one to the day it starts (or today, if already running).
  const onDay = (event: EventView, day: Date) =>
    event.allDay && event.startDate && event.endDate
      ? event.startDate <= dateKey(day) && event.endDate > dateKey(day)
      : dateKey(new Date(Math.max(new Date(event.start).getTime(), today.getTime()))) === dateKey(day);
  const agenda = [
    { label: t("calendar.today"), events: upcoming.filter((event) => onDay(event, today) && (event.allDay || new Date(event.end) > now)) },
    { label: t("calendar.tomorrow"), events: upcoming.filter((event) => onDay(event, tomorrow)) },
  ].filter((group) => group.events.length > 0);
  const calendarConnected = calendarState.account?.status === "connected";

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-bold">{t("dashboard.greeting", { name: user.name })}</h1>
        <p className="mt-1 text-muted">{t("app.tagline")}</p>
      </div>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card className="sm:col-span-2 lg:col-span-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-medium text-muted">{t("calendar.widget.title")}</h2>
            <Link href="/calendar" className="text-sm font-medium text-accent hover:underline">
              {t("calendar.widget.open")}
            </Link>
          </div>
          {agenda.length === 0 ? (
            <p className="mt-2 text-muted">{t(calendarConnected ? "calendar.widget.empty" : "calendar.widget.notConnected")}</p>
          ) : (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {agenda.map((group) => (
                <div key={group.label}>
                  <h3 className="mb-1.5 text-sm font-semibold">{group.label}</h3>
                  <ul className="flex flex-col gap-1.5">
                    {group.events.slice(0, MAX_UPCOMING).map((event) => (
                      <li key={event.id} className="flex gap-3 text-sm">
                        <span className="w-14 shrink-0 text-muted tabular-nums">{event.allDay ? t("calendar.allDay") : time.format(new Date(event.start))}</span>
                        <span className="min-w-0 truncate font-medium">{event.title || "—"}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <h2 className="text-sm font-medium text-muted">{t("nav.notifications")}</h2>
          <p className="mt-2 text-lg font-semibold">{t("dashboard.unread", { count: unread })}</p>
          <Link href="/notifications" className="mt-3 inline-block text-sm font-medium text-accent hover:underline">
            {t("dashboard.viewAll")}
          </Link>
        </Card>
        <Card>
          <h2 className="text-sm font-medium text-muted">{t("modules.shopping.name")}</h2>
          <p className="mt-2 text-lg font-semibold">{t("shopping.widget", { count: onList })}</p>
          {dueCount > 0 && <p className="text-sm text-warning">{t("shopping.widgetDue", { count: dueCount })}</p>}
          <Link href="/shopping" className="mt-3 inline-block text-sm font-medium text-accent hover:underline">
            {t("shopping.openList")}
          </Link>
        </Card>
        <Card>
          <h2 className="text-sm font-medium text-muted">{t("dashboard.worker")}</h2>
          <p className="mt-2 flex items-center gap-2 text-lg font-semibold">
            <span className={cn("size-2.5 shrink-0 rounded-full", workerHealthy ? "bg-accent" : "bg-danger")} />
            {workerText}
          </p>
        </Card>
      </section>

      {mySpaces.length > 0 && (
        <section>
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="text-lg font-semibold">{t("spaces.myHome")}</h2>
            <Link href="/spaces" className="text-sm font-medium text-accent hover:underline">
              {t("spaces.title")}
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {mySpaces.map((space) => (
              <Link key={space.id} href={`/spaces/${space.id}`} className="rounded-full border border-border bg-surface px-4 py-1.5 text-sm font-medium transition hover:border-accent">
                {space.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      {shared.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">{t("sharing.sharedWithMe")}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shared.map((instance) => {
              const m = getModule(instance.module)!;
              return (
                <Link key={instance.id} href={`${m.href}?instance=${instance.id}`} className="group">
                  <Card className="h-full transition group-hover:border-accent">
                    <div className="flex items-start justify-between gap-3">
                      <span className="rounded-lg bg-accent-soft p-2.5 text-accent">
                        <ModuleIcon name={m.icon} className="size-5" />
                      </span>
                      <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-muted">
                        {t(instance.permission === "edit" ? "sharing.permissionEdit" : "sharing.permissionView")}
                      </span>
                    </div>
                    <h3 className="mt-4 font-semibold">{instance.name ?? t(`modules.${m.id}.name`)}</h3>
                    <p className="mt-1 text-sm text-muted">{t("sharing.ownedBy", { owner: instance.owner.name })}</p>
                  </Card>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-lg font-semibold">{t("dashboard.modules")}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleModules.map((m) => (
            <Link key={m.id} href={m.href} className="group">
              <Card className="h-full transition group-hover:border-accent">
                <div className="flex items-start justify-between gap-3">
                  <span className="rounded-lg bg-accent-soft p-2.5 text-accent">
                    <ModuleIcon name={m.icon} className="size-5" />
                  </span>
                  <StatusBadge status={m.status} label={t(`status.${m.status}`)} />
                </div>
                <h3 className="mt-4 font-semibold">{t(`modules.${m.id}.name`)}</h3>
                <p className="mt-1 text-sm text-muted">{t(`modules.${m.id}.description`)}</p>
              </Card>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
