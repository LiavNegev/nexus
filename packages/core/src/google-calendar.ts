/**
 * Google Calendar over plain HTTPS: OAuth helpers, API calls, and the mapping
 * between Google's event format and ours. No Google SDK.
 */

const OAUTH_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

// The Google endpoints can be pointed at a fake server, for tests only. Read on every call
// (not at import time) so a test can set them after the module is loaded.
const oauthTokenUrl = () => process.env.GOOGLE_OAUTH_TOKEN_URL || "https://oauth2.googleapis.com/token";
const oauthRevokeUrl = () => process.env.GOOGLE_OAUTH_REVOKE_URL || "https://oauth2.googleapis.com/revoke";
/** Base of the Google REST APIs; the Calendar and Tasks APIs live below it. */
export const googleApiBase = () => (process.env.GOOGLE_API_BASE_URL || "https://www.googleapis.com").replace(/\/+$/, "");

export const TASKS_SCOPE = "https://www.googleapis.com/auth/tasks";

/** Read the calendar list; read and write events; read and write Google Tasks. Nothing else in the Google account. */
export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events",
  TASKS_SCOPE,
];

export class GoogleError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Google's short error code, e.g. "invalid_grant". */
    readonly code?: string,
    /** Machine-readable reasons from Google's error body, e.g. "ACCESS_TOKEN_SCOPE_INSUFFICIENT". */
    readonly reasons: readonly string[] = [],
  ) {
    super(message);
  }
  /** The token is valid but was granted without the scope this call needs. */
  get scopeInsufficient(): boolean {
    return this.status === 403 && this.reasons.some((reason) => reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT" || reason === "insufficientPermissions");
  }
  /** The stored authorization no longer works; the user has to connect again. */
  get needsReauth(): boolean {
    return this.code === "invalid_grant" || this.status === 401;
  }
}

/** A stuck Google request must not hang a route (and the page behind it) forever. */
export const GOOGLE_TIMEOUT_MS = 10_000;

/** fetch with a deadline; a timeout or network failure becomes a GoogleError (504, code "timeout"/"network"), never needsReauth. */
async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS) });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new GoogleError(timedOut ? "Google did not answer in time" : "Could not reach Google", 504, timedOut ? "timeout" : "network");
  }
}

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function buildAuthUrl(client: OAuthClient, state: string): string {
  const params = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: client.redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    // "offline" + "consent" make Google return a refresh token every time.
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `${OAUTH_AUTH_URL}?${params}`;
}

export interface TokenResponse {
  accessToken: string;
  expiresAt: Date;
  /** Only present on the first exchange. */
  refreshToken?: string;
  /** Space-separated scopes Google actually granted, when it says. */
  scope?: string;
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const response = await fetchWithTimeout(oauthTokenUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const json = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!response.ok || !json.access_token) {
    throw new GoogleError(json.error_description ?? json.error ?? "Token request failed", response.status, json.error);
  }
  return {
    accessToken: json.access_token,
    expiresAt: new Date(Date.now() + (json.expires_in ?? 3600) * 1000),
    refreshToken: json.refresh_token,
    scope: json.scope,
  };
}

export function exchangeCode(client: OAuthClient, code: string): Promise<TokenResponse> {
  return tokenRequest({
    code,
    client_id: client.clientId,
    client_secret: client.clientSecret,
    redirect_uri: client.redirectUri,
    grant_type: "authorization_code",
  });
}

export function refreshAccessToken(client: OAuthClient, refreshToken: string): Promise<TokenResponse> {
  return tokenRequest({
    refresh_token: refreshToken,
    client_id: client.clientId,
    client_secret: client.clientSecret,
    grant_type: "refresh_token",
  });
}

export async function revokeToken(token: string): Promise<void> {
  await fetchWithTimeout(oauthRevokeUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
  }).catch(() => undefined);
}

interface GoogleErrorBody {
  error?: { message?: string; status?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] };
}

/** Reasons Google puts in an error body, in either of its two formats. */
export function errorReasons(body: GoogleErrorBody): string[] {
  const reasons = [...(body.error?.errors ?? []), ...(body.error?.details ?? [])].map((entry) => entry.reason);
  return reasons.filter((reason): reason is string => typeof reason === "string");
}

/** One authenticated JSON call to a Google REST API. Errors become GoogleError; bodies are never passed on. */
export async function googleApi<T>(base: string, accessToken: string, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetchWithTimeout(base + path, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (response.status === 204) return undefined as T;
  const json = (await response.json().catch(() => ({}))) as GoogleErrorBody;
  if (!response.ok) {
    throw new GoogleError(json.error?.message ?? `Google API ${response.status}`, response.status, json.error?.status, errorReasons(json));
  }
  return json as T;
}

const api = <T>(accessToken: string, path: string, init?: { method?: string; body?: unknown }) =>
  googleApi<T>(`${googleApiBase()}/calendar/v3`, accessToken, path, init);

// ----- calendar list -----

export interface GoogleCalendar {
  id: string;
  summary: string;
  summaryOverride?: string;
  backgroundColor?: string;
  primary?: boolean;
  accessRole: "owner" | "writer" | "reader" | "freeBusyReader";
  deleted?: boolean;
}

export async function listCalendars(accessToken: string): Promise<GoogleCalendar[]> {
  const calendars: GoogleCalendar[] = [];
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams({ maxResults: "250" });
    if (pageToken) query.set("pageToken", pageToken);
    const page = await api<{ items?: GoogleCalendar[]; nextPageToken?: string }>(accessToken, `/users/me/calendarList?${query}`);
    calendars.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return calendars.filter((calendar) => !calendar.deleted);
}

// ----- events -----

interface GoogleEventTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

export interface GoogleEvent {
  id: string;
  status?: "confirmed" | "tentative" | "cancelled";
  summary?: string;
  description?: string;
  location?: string;
  start?: GoogleEventTime;
  end?: GoogleEventTime;
  recurringEventId?: string;
  htmlLink?: string;
  colorId?: string;
}

export interface ListEventsOptions {
  timeMin: Date;
  timeMax: Date;
  /** Only events changed since then, including deleted ones (for incremental sync). */
  updatedMin?: Date;
}

/** Events in a time window. Recurring events come back as their individual occurrences. */
export async function listEvents(accessToken: string, calendarId: string, options: ListEventsOptions): Promise<GoogleEvent[]> {
  const events: GoogleEvent[] = [];
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams({
      singleEvents: "true",
      maxResults: "2500",
      timeMin: options.timeMin.toISOString(),
      timeMax: options.timeMax.toISOString(),
    });
    if (options.updatedMin) {
      query.set("updatedMin", options.updatedMin.toISOString());
      query.set("showDeleted", "true");
    }
    if (pageToken) query.set("pageToken", pageToken);
    const page = await api<{ items?: GoogleEvent[]; nextPageToken?: string }>(
      accessToken,
      `/calendars/${encodeURIComponent(calendarId)}/events?${query}`,
    );
    events.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return events;
}

export type Recurrence = "none" | "daily" | "weekly" | "monthly" | "yearly";

export interface EventInput {
  title: string;
  description?: string | null;
  location?: string | null;
  allDay: boolean;
  /** Timed events: ISO date-times. All-day events: YYYY-MM-DD, end exclusive. */
  start: string;
  end: string;
  /** Only used when creating. */
  recurrence?: Recurrence;
  /** Google event color id; null resets to the calendar color; undefined leaves it unchanged. */
  colorId?: string | null;
}

const RRULE: Record<Exclude<Recurrence, "none">, string> = {
  daily: "RRULE:FREQ=DAILY",
  weekly: "RRULE:FREQ=WEEKLY",
  monthly: "RRULE:FREQ=MONTHLY",
  yearly: "RRULE:FREQ=YEARLY",
};

/** Our event fields in Google's request format. */
export function toGoogleEvent(input: EventInput, timeZone: string): Record<string, unknown> {
  const time = (value: string): GoogleEventTime => (input.allDay ? { date: value } : { dateTime: value, timeZone });
  return {
    summary: input.title,
    description: input.description ?? "",
    location: input.location ?? "",
    start: time(input.start),
    end: time(input.end),
    ...(input.colorId === undefined ? {} : { colorId: input.colorId }),
    ...(input.recurrence && input.recurrence !== "none" ? { recurrence: [RRULE[input.recurrence]] } : {}),
  };
}

export interface EventRow {
  googleId: string;
  title: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  startAt: Date;
  endAt: Date;
  startDate: string | null;
  endDate: string | null;
  recurringEventId: string | null;
  htmlLink: string | null;
  colorId: string | null;
}

/** A Google event as a database row, or null when it should not be stored (cancelled, malformed). */
export function fromGoogleEvent(event: GoogleEvent): EventRow | null {
  if (event.status === "cancelled" || !event.start || !event.end) return null;
  const allDay = event.start.date !== undefined;
  const startRaw = event.start.date ?? event.start.dateTime;
  const endRaw = event.end.date ?? event.end.dateTime;
  if (!startRaw || !endRaw) return null;
  // All-day dates are stored at UTC midnight; the date strings are what the UI shows.
  const startAt = new Date(allDay ? `${startRaw}T00:00:00Z` : startRaw);
  const endAt = new Date(allDay ? `${endRaw}T00:00:00Z` : endRaw);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) return null;
  return {
    googleId: event.id,
    title: event.summary ?? "",
    description: event.description || null,
    location: event.location || null,
    allDay,
    startAt,
    endAt,
    startDate: allDay ? startRaw : null,
    endDate: allDay ? endRaw : null,
    recurringEventId: event.recurringEventId ?? null,
    htmlLink: event.htmlLink ?? null,
    colorId: event.colorId ?? null,
  };
}

export function createEvent(accessToken: string, calendarId: string, body: Record<string, unknown>): Promise<GoogleEvent> {
  return api<GoogleEvent>(accessToken, `/calendars/${encodeURIComponent(calendarId)}/events`, { method: "POST", body });
}

export function patchEvent(accessToken: string, calendarId: string, eventId: string, body: Record<string, unknown>): Promise<GoogleEvent> {
  return api<GoogleEvent>(accessToken, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, {
    method: "PATCH",
    body,
  });
}

export async function deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void> {
  try {
    await api<void>(accessToken, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, { method: "DELETE" });
  } catch (error) {
    // Already deleted in Google: the goal is reached.
    if (error instanceof GoogleError && (error.status === 404 || error.status === 410)) return;
    throw error;
  }
}

/** How far back and ahead events are kept locally. */
export function syncWindow(now: Date): { timeMin: Date; timeMax: Date } {
  const day = 24 * 60 * 60 * 1000;
  return { timeMin: new Date(now.getTime() - 90 * day), timeMax: new Date(now.getTime() + 400 * day) };
}
