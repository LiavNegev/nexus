import { getCalendarState } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";

/**
 * Where a user goes to connect Google for Tasks: straight to the consent flow when they
 * already have a Google client (their own, or the server's with an https address), else
 * the calendar page, which explains what is missing.
 */
export async function connectHrefFor(userId: string): Promise<string> {
  const state = await getCalendarState(getDb(), userId);
  const ready = state.account !== null || (state.serverClient.configured && state.serverClient.redirectUri !== null);
  return ready ? "/api/v1/calendar/oauth/start" : "/calendar";
}
