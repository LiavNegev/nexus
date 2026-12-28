import { notificationText } from "@panel/core/notification-text";
import { listNotifications } from "@panel/core/notifications";
import { getDb } from "@panel/db";
import { SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { getFormatter, getLocale, getTimeZone, getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { requireUser } from "@/lib/session";
import { MarkAllReadButton, MarkReadButton } from "./buttons";
import { relativeTime } from "@/lib/format";
import { deferPage } from "@/lib/defer-page";

const severityDot = {
  info: "bg-muted",
  warning: "bg-warning",
  critical: "bg-danger",
} as const;

async function NotificationsPage() {
  const user = await requireUser();
  const [t, format, locale, timeZone, items] = await Promise.all([
    getTranslations("notifications"),
    getFormatter(),
    getLocale(),
    getTimeZone(),
    listNotifications(getDb(), user.id, 100),
  ]);
  const now = new Date();
  const hasUnread = items.some((n) => !n.readAt);

  // Written by the same code as a push, so both say the same.
  const text = (item: (typeof items)[number]) => notificationText(item, { locale: locale === "en" ? "en" : "he", timeFormat: user.timeFormat, dateFormat: user.dateFormat, timeZone });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="type-page-title">{t("title")}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/settings/notifications" className="glow inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium transition hover:bg-surface-2">
            <SlidersHorizontal aria-hidden className="size-4" />
            {t("settingsLink")}
          </Link>
          {hasUnread && <MarkAllReadButton label={t("markAllRead")} />}
        </div>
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
                      {text(n)}
                    </Link>
                  ) : (
                    <p className="font-medium">{text(n)}</p>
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

// Sent whole when ready within 200 ms; otherwise the page loader first (lib/defer-page.tsx).
export default deferPage(NotificationsPage);
