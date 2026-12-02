import { getCalendarState } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { requireModulePage } from "@/lib/module-page";
import { CalendarApp } from "./calendar-app";

export const metadata: Metadata = { title: "Calendar" };

const FLASH_ERRORS = new Set(["denied", "state", "exchange", "no_client"]);

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ error?: string; instance?: string }> }) {
  const { error, instance } = await searchParams;
  const { access, view } = await requireModulePage("calendar", instance);
  return <CalendarApp initialState={await getCalendarState(getDb(), access.ownerId)} flash={error && FLASH_ERRORS.has(error) ? error : null} instance={view} />;
}
