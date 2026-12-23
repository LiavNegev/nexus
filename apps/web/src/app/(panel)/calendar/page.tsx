import { canItem, visibleItems } from "@panel/core/authz";
import { getCalendarState } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OWN_INSTANCE } from "@/lib/instance";
import { requireModulePage } from "@/lib/module-page";
import { connectHrefFor } from "../tasks/connect-href";
import { CalendarApp } from "./calendar-app";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.calendar.name") };
}

const FLASH_ERRORS = new Set(["denied", "state", "exchange", "no_client"]);

async function CalendarPage({ searchParams }: { searchParams: Promise<{ error?: string; instance?: string; tasksInstance?: string }> }) {
  const { error, instance, tasksInstance } = await searchParams;
  const { user, access, view } = await requireModulePage("calendar", instance);
  // The side panel shows the viewer's OWN tasks unless a shared tasks instance is asked for
  // (a calendar share never grants Tasks).
  const tasksView = tasksInstance ? (await requireModulePage("tasks", tasksInstance)).view : OWN_INSTANCE;
  return (
    <CalendarApp
      initialState={await getCalendarState(getDb(), access.ownerId, visibleItems(access), (id) => canItem(access, id, "edit"), access.access === "owner")}
      flash={error && FLASH_ERRORS.has(error) ? error : null}
      instance={view}
      tasks={{ view: tasksView, connectHref: tasksView.access === "owner" ? await connectHrefFor(user.id) : undefined }}
    />
  );
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(CalendarPage, <Skeleton />);
