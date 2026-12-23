import { listBriefTiles } from "@panel/core/briefs";
import { countUnread } from "@panel/core/notifications";
import { getDb, schema } from "@panel/db";
import { eq } from "drizzle-orm";
import { getFormatter, getTranslations } from "next-intl/server";
import { Bell } from "lucide-react";
import { BriefTiles, ShortcutChip } from "@/components/briefs/brief-tiles";
import { Led } from "@/components/ui";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

// The worker reports every minute; three missed beats means something is wrong.
const WORKER_STALE_MS = 3 * 60 * 1000;

async function DashboardPage() {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();

  // Only the tile list is read here; every brief card loads its own data in the browser, so a
  // slow or broken integration cannot hold up the page.
  const [t, format, unread, [heartbeat], tiles] = await Promise.all([
    getTranslations(),
    getFormatter(),
    countUnread(db, user.id),
    db.select().from(schema.systemState).where(eq(schema.systemState.key, "worker.heartbeat")).limit(1),
    listBriefTiles(db, user),
  ]);

  const lastSeen = heartbeat?.updatedAt;
  const workerHealthy = lastSeen !== undefined && now.getTime() - lastSeen.getTime() < WORKER_STALE_MS;
  // Health is a dot; words only when the background service stopped reporting.
  const workerText = !lastSeen ? t("dashboard.workerNever") : t(workerHealthy ? "dashboard.workerOk" : "dashboard.workerStale", { time: relativeTime(format, lastSeen, now) });

  const extras = (
    <>
      <ShortcutChip href="/notifications" label={t("nav.notifications")} icon={<Bell className="size-4" />} hint={t("dashboard.unread", { count: unread })}>
        {unread > 0 ? (
          <span className="rounded-full bg-accent px-1.5 font-mono text-xs tabular-nums text-accent-fg">
            {unread}
            <span className="sr-only"> {t("dashboard.unread", { count: unread })}</span>
          </span>
        ) : (
          <span className="sr-only">{t("dashboard.unread", { count: 0 })}</span>
        )}
      </ShortcutChip>
      <span title={workerText} className={cn("inline-flex h-10 items-center gap-2 px-2 text-xs text-muted", workerHealthy && "ms-auto")}>
        <Led tone={workerHealthy ? "ok" : "danger"} />
        {workerHealthy ? <span className="sr-only">{workerText}</span> : <span className="text-text">{workerText}</span>}
      </span>
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="type-page-title">{t("dashboard.greeting", { name: user.name })}</h1>
        <p className="mt-1 text-muted">{t("app.tagline")}</p>
      </div>

      <BriefTiles tiles={tiles} extras={extras} />
    </div>
  );
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(DashboardPage, <Skeleton />);
