import { getCalendarState } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { CalendarApp } from "./calendar-app";

export const metadata: Metadata = { title: "Calendar" };

const FLASH_ERRORS = new Set(["denied", "state", "exchange", "no_client"]);

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { error } = await searchParams;
  return <CalendarApp initialState={await getCalendarState(getDb(), user.id)} flash={error && FLASH_ERRORS.has(error) ? error : null} />;
}
