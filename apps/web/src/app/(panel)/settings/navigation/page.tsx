import { availableNav } from "@panel/core/nav";
import { getNavPrefs } from "@panel/core/preferences-store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { deferPage } from "@/lib/defer-page";
import { requireUser } from "@/lib/session";
import { SettingsSubPage } from "../sub-page";
import { BarEditor } from "./bar-editor";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings.bar"))("title") };
}

async function NavigationSettingsPage() {
  const user = await requireUser();
  const t = await getTranslations("settings.bar");
  return (
    <SettingsSubPage title={t("title")} intro={t("intro")}>
      <BarEditor initial={await getNavPrefs(getDb(), user.id)} available={availableNav(user.role === "admin")} />
    </SettingsSubPage>
  );
}

export default deferPage(NavigationSettingsPage);
