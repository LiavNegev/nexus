import "server-only";
import { CalendarWriteError } from "@panel/core/calendar-store";
import { GoogleError } from "@panel/core/google-calendar";
import { NextResponse } from "next/server";
import { z } from "zod";

export const OAUTH_CALLBACK_PATH = "/api/v1/calendar/oauth/callback";
export const OAUTH_STATE_COOKIE = "panel_gcal_state";

export const oauthClientSchema = z.object({
  clientId: z.string().trim().min(10).max(300),
  clientSecret: z.string().trim().min(10).max(300),
  redirectUri: z
    .url()
    .max(300)
    .refine((value) => {
      const url = new URL(value);
      // Google only accepts HTTPS redirect addresses, except for localhost.
      const secure = url.protocol === "https:" || url.hostname === "localhost";
      return secure && url.pathname === OAUTH_CALLBACK_PATH && !url.search && !url.hash;
    }),
});

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const eventSchema = z
  .object({
    calendarId: z.uuid().optional(),
    title: z.string().trim().min(1).max(300),
    description: z.string().max(5000).nullable().optional(),
    location: z.string().max(500).nullable().optional(),
    allDay: z.boolean(),
    start: z.string().max(40),
    end: z.string().max(40),
    recurrence: z.enum(["none", "daily", "weekly", "monthly", "yearly"]).optional(),
    colorId: z.enum(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"]).nullable().optional(),
    scope: z.enum(["this", "all"]).default("this"),
  })
  .refine((event) => {
    if (event.allDay) return DATE.test(event.start) && DATE.test(event.end) && event.end > event.start;
    const start = Date.parse(event.start);
    const end = Date.parse(event.end);
    // Timed events must carry an offset, so the moment is unambiguous.
    const hasOffset = (value: string) => /(Z|[+-]\d{2}:\d{2})$/.test(value);
    return hasOffset(event.start) && hasOffset(event.end) && Number.isFinite(start) && Number.isFinite(end) && end > start;
  });

/** Turns a failure while talking to Google into a response the UI can explain. */
export function calendarErrorResponse(error: unknown): Response {
  if (error instanceof CalendarWriteError) {
    const status = error.code === "not_found" ? 404 : error.code === "read_only" ? 403 : 409;
    return NextResponse.json({ error: error.code }, { status });
  }
  if (error instanceof GoogleError) {
    console.error("[calendar] Google error:", error.status, error.code, error.message);
    return NextResponse.json({ error: error.needsReauth ? "needs_auth" : "google_error" }, { status: 502 });
  }
  console.error("[calendar] unexpected error:", error);
  return NextResponse.json({ error: "internal_error" }, { status: 500 });
}
