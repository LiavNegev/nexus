import { getNotificationPrefs } from "@panel/core/preferences-store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { deferPage } from "@/lib/defer-page";
import { notificationSettingsView } from "@/lib/preferences-api";
import { requireUser } from "@/lib/session";
import { SettingsSubPage } from "../sub-page";
import { NotificationSettings } from "./notification-settings";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings.notifications"))("title") };
}

async function NotificationSettingsPage() {
  const user = await requireUser();
  const t = await getTranslations("settings.notifications");
  return (
    <SettingsSubPage title={t("title")} intro={t("intro")}>
      <NotificationSettings initial={await notificationSettingsView(user, await getNotificationPrefs(getDb(), user.id))} />
    </SettingsSubPage>
  );
}

export default deferPage(NotificationSettingsPage);
