import { listBriefTiles } from "@panel/core/briefs";
import { countUnread } from "@panel/core/notifications";
import { getDb, schema } from "@panel/db";
import { eq } from "drizzle-orm";
import { getFormatter, getTranslations } from "next-intl/server";
import { BriefTiles } from "@/components/briefs/brief-tiles";
import { GoLink } from "@/components/go-link";
import { Card, Led } from "@/components/ui";
import { relativeTime } from "@/lib/format";
import { requireUser } from "@/lib/session";

// The worker reports every minute; three missed beats means something is wrong.
const WORKER_STALE_MS = 3 * 60 * 1000;

export default async function DashboardPage() {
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
  const workerText = !lastSeen
    ? t("dashboard.workerNever")
    : t(workerHealthy ? "dashboard.workerOk" : "dashboard.workerStale", {
        time: relativeTime(format, lastSeen, now),
      });

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-bold">{t("dashboard.greeting", { name: user.name })}</h1>
        <p className="mt-1 text-muted">{t("app.tagline")}</p>
      </div>

      <BriefTiles tiles={tiles} />

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <h2 className="text-sm font-medium text-muted">{t("nav.notifications")}</h2>
          <p className="mt-2 text-lg font-semibold">{t("dashboard.unread", { count: unread })}</p>
          <GoLink href="/notifications" className="mt-3">
            {t("dashboard.viewAll")}
          </GoLink>
        </Card>
        <Card>
          <h2 className="text-sm font-medium text-muted">{t("dashboard.worker")}</h2>
          <p className="mt-2 flex items-center gap-2 text-lg font-semibold">
            <Led tone={workerHealthy ? "ok" : "danger"} />
            {workerText}
          </p>
        </Card>
      </section>
    </div>
  );
}
