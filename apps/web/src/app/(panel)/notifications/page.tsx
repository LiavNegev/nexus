import { listNotifications } from "@panel/core/notifications";
import { getDb } from "@panel/db";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { requireUser } from "@/lib/session";
import { MarkAllReadButton, MarkReadButton } from "./buttons";
import { relativeTime } from "@/lib/format";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

const severityDot = {
  info: "bg-muted",
  warning: "bg-warning",
  critical: "bg-danger",
} as const;

async function NotificationsPage() {
  const user = await requireUser();
  const [t, format, items] = await Promise.all([
    getTranslations("notifications"),
    getFormatter(),
    listNotifications(getDb(), user.id, 100),
  ]);
  const now = new Date();
  const hasUnread = items.some((n) => !n.readAt);

  // A notification kind without a translation still shows, as its raw key.
  const text = (kind: string, params: Record<string, string | number>) =>
    t.has(`kinds.${kind}`) ? t(`kinds.${kind}`, params) : kind;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="type-page-title">{t("title")}</h1>
        {hasUnread && <MarkAllReadButton label={t("markAllRead")} />}
      </div>

      {items.length === 0 ? (
        <Card className="text-muted">{t("empty")}</Card>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((n) => (
            <li key={n.id}>
              <Card className={cn("flex items-start gap-3 p-4", n.readAt && "opacity-60")}>
                <span className={cn("mt-2 size-2.5 shrink-0 rounded-full", severityDot[n.severity])} />
                <div className="min-w-0 flex-1">
                  {n.link ? (
                    <Link href={n.link} className="font-medium hover:underline">
                      {text(n.kind, n.params)}
                    </Link>
                  ) : (
                    <p className="font-medium">{text(n.kind, n.params)}</p>
                  )}
                  <p className="mt-1 text-sm text-muted">{relativeTime(format, n.createdAt, now)}</p>
                </div>
                {!n.readAt && <MarkReadButton id={n.id} label={t("markRead")} />}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(NotificationsPage, <Skeleton />);
