import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ShareButton } from "@/components/share-button";
import { SharedBanner } from "@/components/shared-banner";
import { requireModulePage } from "@/lib/module-page";
import { connectHrefFor } from "./connect-href";
import { TasksPanel } from "./tasks-panel";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export const metadata: Metadata = { title: "Tasks" };

/** Standalone Tasks page: for people who only got Tasks shared, and as a direct link. */
async function TasksPage({ searchParams }: { searchParams: Promise<{ instance?: string; list?: string }> }) {
  const { instance, list } = await searchParams;
  const { user, view } = await requireModulePage("tasks", instance);
  const t = await getTranslations("modules.tasks");
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="me-auto text-2xl font-bold">{t("name")}</h1>
        {view.access === "owner" && <ShareButton module="tasks" />}
      </div>
      <SharedBanner view={view} />
      <TasksPanel instance={view} connectHref={view.access === "owner" ? await connectHrefFor(user.id) : undefined} initialListId={list} />
    </div>
  );
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(TasksPage, <Skeleton />);
