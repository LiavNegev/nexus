import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { and, asc, eq, gt, inArray, lt, notInArray, sql } from "drizzle-orm";
import { decryptSecret, encryptSecret } from "./crypto";
import {
  createEvent,
  deleteEvent,
  exchangeCode,
  fromGoogleEvent,
  GoogleError,
  listCalendars,
  listEvents,
  patchEvent,
  refreshAccessToken,
  revokeToken,
  syncWindow,
  toGoogleEvent,
  type EventInput,
  type EventRow,
  type GoogleEvent,
  type OAuthClient,
} from "./google-calendar";
import { serverClientCredentials, serverClientInfo, type ServerClientInfo } from "./google-oauth";

const { calendarAccounts: accounts, calendars, calendarEvents: events } = schema;

type Account = typeof accounts.$inferSelect;
type Calendar = typeof calendars.$inferSelect;

const timeZone = () => process.env.TZ ?? "Asia/Jerusalem";
const FULL_SYNC_EVERY_MS = 24 * 60 * 60 * 1000;
/** Incremental syncs look back a little further than the last sync, to be safe against clock skew. */
const INCREMENTAL_OVERLAP_MS = 5 * 60 * 1000;

// ----- account -----

export async function getAccount(db: Database, userId: string): Promise<Account | null> {
  const [account] = await db.select().from(accounts).where(eq(accounts.userId, userId)).limit(1);
  return account ?? null;
}

/**
 * What a row stores instead of an encrypted client when it uses the server-level client
 * (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET). Never a real ciphertext (those start with "v1:"),
 * and no schema change: the id and secret are read from the environment at use time, so
 * rotating them in .env needs no database edit.
 */
const SERVER_CLIENT = "server";

export function usesServerClient(account: Pick<Account, "clientIdEnc">): boolean {
  return account.clientIdEnc === SERVER_CLIENT;
}

function oauthClient(account: Account): OAuthClient {
  if (usesServerClient(account)) {
    const credentials = serverClientCredentials();
    if (!credentials) throw new GoogleError("The server's Google OAuth client is no longer configured", 400, "server_client_missing");
    return { ...credentials, redirectUri: account.redirectUri };
  }
  return {
    clientId: decryptSecret(account.clientIdEnc),
    clientSecret: decryptSecret(account.clientSecretEnc),
    redirectUri: account.redirectUri,
  };
}

/** Stores the Google OAuth client. Any previous connection of this user is dropped. */
export async function saveOAuthClient(db: Database, userId: string, client: OAuthClient): Promise<void> {
  await db.delete(accounts).where(eq(accounts.userId, userId));
  await db.insert(accounts).values({
    userId,
    clientIdEnc: encryptSecret(client.clientId),
    clientSecretEnc: encryptSecret(client.clientSecret),
    redirectUri: client.redirectUri,
  });
}

export async function getOAuthClient(db: Database, userId: string): Promise<OAuthClient | null> {
  const account = await getAccount(db, userId);
  return account ? oauthClient(account) : null;
}

/**
 * The client to start (or restart) consent with: the user's own when stored, else the
 * server's, which is then remembered on the user's row together with the redirect URI.
 * null when neither exists, or the server client has no https address to return to.
 */
export async function ensureOAuthClient(db: Database, userId: string): Promise<OAuthClient | null> {
  const account = await getAccount(db, userId);
  if (account) return oauthClient(account);
  const credentials = serverClientCredentials();
  const { redirectUri } = serverClientInfo();
  if (!credentials || !redirectUri) return null;
  await db.insert(accounts).values({ userId, clientIdEnc: SERVER_CLIENT, clientSecretEnc: SERVER_CLIENT, redirectUri }).onConflictDoNothing();
  return { ...credentials, redirectUri };
}

/** Second half of the OAuth flow: trades the code from Google for tokens. */
export async function completeAuthorization(db: Database, userId: string, code: string): Promise<void> {
  const account = await getAccount(db, userId);
  if (!account) throw new Error("No OAuth client saved");
  const tokens = await exchangeCode(oauthClient(account), code);
  if (!tokens.refreshToken && !account.refreshTokenEnc) {
    throw new GoogleError("Google did not return a refresh token", 400, "no_refresh_token");
  }
  await db
    .update(accounts)
    .set({
      refreshTokenEnc: tokens.refreshToken ? encryptSecret(tokens.refreshToken) : account.refreshTokenEnc,
      accessTokenEnc: encryptSecret(tokens.accessToken),
      accessTokenExpiresAt: tokens.expiresAt,
      status: "connected",
      lastError: null,
    })
    .where(eq(accounts.id, account.id));
}

export async function disconnect(db: Database, userId: string): Promise<void> {
  const account = await getAccount(db, userId);
  if (!account) return;
  if (account.refreshTokenEnc) await revokeToken(decryptSecret(account.refreshTokenEnc));
  await db.delete(accounts).where(eq(accounts.id, account.id));
}

// One refresh per account at a time: a burst of requests with an expired token would
// otherwise each call Google's token endpoint. One web process, so an in-process Map is enough.
const refreshing = new Map<string, Promise<string>>();

/** A valid access token, refreshed when it is about to expire (or always, with `force`). */
async function accessToken(db: Database, account: Account, force = false): Promise<string> {
  if (!force && account.accessTokenEnc && account.accessTokenExpiresAt && account.accessTokenExpiresAt.getTime() > Date.now() + 60_000) {
    return decryptSecret(account.accessTokenEnc);
  }
  if (!account.refreshTokenEnc) throw new GoogleError("Not connected to Google", 401, "not_connected");
  const refreshToken = account.refreshTokenEnc;
  const running = refreshing.get(account.id);
  if (running) return running;
  const promise = (async () => {
    try {
      const tokens = await refreshAccessToken(oauthClient(account), decryptSecret(refreshToken));
      await db
        .update(accounts)
        .set({ accessTokenEnc: encryptSecret(tokens.accessToken), accessTokenExpiresAt: tokens.expiresAt, status: "connected", lastError: null })
        .where(eq(accounts.id, account.id));
      return tokens.accessToken;
    } catch (error) {
      await recordFailure(db, account, error);
      throw error;
    } finally {
      refreshing.delete(account.id);
    }
  })();
  refreshing.set(account.id, promise);
  return promise;
}

/**
 * Runs a Google call for a user's connection with a valid access token. When Google answers
 * 401 (token revoked or expired early) the token is refreshed once and the call repeated.
 * Used by Google Tasks, which shares the calendar connection instead of storing its own.
 * Throws CalendarWriteError("not_connected") when there is no usable connection.
 */
export async function withGoogleToken<T>(db: Database, userId: string, call: (token: string) => Promise<T>): Promise<T> {
  const account = await getAccount(db, userId);
  if (!account || account.status === "needs_auth" || !account.refreshTokenEnc) throw new CalendarWriteError("not_connected");
  try {
    return await call(await accessToken(db, account));
  } catch (error) {
    if (!(error instanceof GoogleError) || error.status !== 401) throw error;
    return call(await accessToken(db, account, true));
  }
}

async function recordFailure(db: Database, account: Account, error: unknown): Promise<void> {
  const reauth = error instanceof GoogleError && error.needsReauth;
  await db
    .update(accounts)
    .set({ status: reauth ? "needs_auth" : "error", lastError: error instanceof Error ? error.message.slice(0, 300) : "Unknown error" })
    .where(eq(accounts.id, account.id));
}

// ----- sync -----

function eventValues(calendarId: string, row: EventRow): typeof events.$inferInsert {
  return { calendarId, ...row };
}

async function upsertEvents(db: Database, calendarId: string, rows: EventRow[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 500) {
    await db
      .insert(events)
      .values(rows.slice(i, i + 500).map((row) => eventValues(calendarId, row)))
      .onConflictDoUpdate({
        target: [events.calendarId, events.googleId],
        set: {
          title: sql`excluded.title`,
          description: sql`excluded.description`,
          location: sql`excluded.location`,
          allDay: sql`excluded.all_day`,
          startAt: sql`excluded.start_at`,
          endAt: sql`excluded.end_at`,
          startDate: sql`excluded.start_date`,
          endDate: sql`excluded.end_date`,
          recurringEventId: sql`excluded.recurring_event_id`,
          htmlLink: sql`excluded.html_link`,
          colorId: sql`excluded.color_id`,
        },
      });
  }
}

/** Applies a batch from Google: stores live events, removes cancelled ones. */
async function applyEvents(db: Database, calendarId: string, googleEvents: GoogleEvent[]): Promise<void> {
  const rows: EventRow[] = [];
  const removed: string[] = [];
  for (const event of googleEvents) {
    const row = fromGoogleEvent(event);
    if (row) rows.push(row);
    else removed.push(event.id);
  }
  // The same id can appear twice in one batch; the last version wins.
  const unique = [...new Map(rows.map((row) => [row.googleId, row])).values()];
  if (unique.length) await upsertEvents(db, calendarId, unique);
  if (removed.length) await db.delete(events).where(and(eq(events.calendarId, calendarId), inArray(events.googleId, removed)));
}

async function syncCalendar(db: Database, token: string, calendar: Calendar, forceFull: boolean): Promise<void> {
  const now = new Date();
  const window = syncWindow(now);
  const full = forceFull || !calendar.fullSyncAt || now.getTime() - calendar.fullSyncAt.getTime() > FULL_SYNC_EVERY_MS;

  if (full) {
    const rows = (await listEvents(token, calendar.googleId, window)).map(fromGoogleEvent).filter((row) => row !== null);
    const unique = [...new Map(rows.map((row) => [row.googleId, row])).values()];
    await db.transaction(async (tx) => {
      await tx.delete(events).where(eq(events.calendarId, calendar.id));
      await upsertEvents(tx as unknown as Database, calendar.id, unique);
      await tx.update(calendars).set({ fullSyncAt: now, syncedAt: now }).where(eq(calendars.id, calendar.id));
    });
    return;
  }

  const updatedMin = new Date((calendar.syncedAt ?? now).getTime() - INCREMENTAL_OVERLAP_MS);
  await applyEvents(db, calendar.id, await listEvents(token, calendar.googleId, { ...window, updatedMin }));
  await db.update(calendars).set({ syncedAt: now }).where(eq(calendars.id, calendar.id));
}

async function syncCalendarList(db: Database, token: string, account: Account): Promise<void> {
  const remote = await listCalendars(token);
  for (const calendar of remote) {
    const values = {
      name: calendar.summaryOverride ?? calendar.summary,
      color: calendar.backgroundColor ?? null,
      isPrimary: calendar.primary ?? false,
      writable: calendar.accessRole === "owner" || calendar.accessRole === "writer",
    };
    await db
      .insert(calendars)
      .values({ accountId: account.id, userId: account.userId, googleId: calendar.id, ...values })
      .onConflictDoUpdate({ target: [calendars.accountId, calendars.googleId], set: values });
  }
  // Calendars removed in Google disappear here too, with their events.
  const ids = remote.map((calendar) => calendar.id);
  await db.delete(calendars).where(ids.length ? and(eq(calendars.accountId, account.id), notInArray(calendars.googleId, ids)) : eq(calendars.accountId, account.id));
}

/** Pulls the calendar list and the events of every selected calendar from Google. */
export async function syncAccount(db: Database, account: Account, options: { full?: boolean } = {}): Promise<void> {
  if (account.status === "needs_auth" || !account.refreshTokenEnc) return;
  try {
    const token = await accessToken(db, account);
    await syncCalendarList(db, token, account);
    const selected = await db.select().from(calendars).where(and(eq(calendars.accountId, account.id), eq(calendars.selected, true)));
    for (const calendar of selected) await syncCalendar(db, token, calendar, options.full ?? false);
    await db.update(accounts).set({ lastSyncAt: new Date(), status: "connected", lastError: null }).where(eq(accounts.id, account.id));
  } catch (error) {
    await recordFailure(db, account, error);
    throw error;
  }
}

export async function syncUser(db: Database, userId: string, options: { full?: boolean } = {}): Promise<void> {
  const account = await getAccount(db, userId);
  if (account) await syncAccount(db, account, options);
}

const RETRY_FAST_MS = 60 * 60_000;

/**
 * Whether the background job should try an account that failed last time: every run in
 * the first hour after its last good sync (most failures are a Google hiccup or a database
 * timeout), then once an hour, so an error that never fixes itself is not retried and
 * logged every five minutes forever.
 */
export function shouldRetry(account: Pick<Account, "status" | "lastSyncAt" | "createdAt">, now = new Date()): boolean {
  if (account.status === "connected") return true;
  if (account.status !== "error") return false;
  // Never synced yet (the first import failed): count from when it was connected.
  const sinceGood = now.getTime() - (account.lastSyncAt ?? account.createdAt).getTime();
  return sinceGood < RETRY_FAST_MS || now.getMinutes() < 5;
}

/**
 * For the background job: connected accounts, and failed ones on the pace of shouldRetry.
 * Only an account Google no longer accepts (needs_auth) waits for the user. One failing
 * account does not stop the others; a failure is logged when an account first fails.
 */
export async function syncAllAccounts(db: Database): Promise<{ synced: number; failed: number }> {
  const all = (await db.select().from(accounts).where(inArray(accounts.status, ["connected", "error"]))).filter((account) => shouldRetry(account));
  let failed = 0;
  for (const account of all) {
    try {
      await syncAccount(db, account);
    } catch (error) {
      failed += 1;
      if (account.status === "connected") console.error(`[calendar] sync failed for account ${account.id}:`, error instanceof Error ? error.message : error);
    }
  }
  return { synced: all.length - failed, failed };
}

// ----- reading -----

export interface CalendarView {
  id: string;
  name: string;
  color: string | null;
  isPrimary: boolean;
  writable: boolean;
  selected: boolean;
}

export interface CalendarState {
  /** null when no Google client has been saved yet. */
  account: {
    status: Account["status"];
    lastError: string | null;
    lastSyncAt: string | null;
    redirectUri: string;
    /** True when the connection uses the server-level client from the environment. */
    serverClient: boolean;
  } | null;
  calendars: CalendarView[];
  /** The server-level Google client (env), for the connect screen. */
  serverClient: ServerClientInfo;
}

/**
 * `items` = the calendar ids the caller may see (item-level shares, ADR-022); null/omitted = all.
 * `isOwner` false (a grantee): the owner's connection status is kept, but its last error and
 * redirect address are not shown, since they are about the owner's Google setup, not the calendars.
 */
export async function getCalendarState(
  db: Database,
  userId: string,
  items: ReadonlySet<string> | null = null,
  /** Per calendar: may the caller write there? A calendar they may not write to is shown as read-only. */
  canWrite: CalendarGuard = () => true,
  isOwner = true,
): Promise<CalendarState> {
  const account = await getAccount(db, userId);
  const serverClient = serverClientInfo();
  if (!account) return { account: null, calendars: [], serverClient };
  const rows = await db.select().from(calendars).where(eq(calendars.accountId, account.id)).orderBy(asc(calendars.name));
  return {
    account: {
      status: account.status,
      lastError: isOwner ? account.lastError : null,
      lastSyncAt: account.lastSyncAt?.toISOString() ?? null,
      redirectUri: isOwner ? account.redirectUri : "",
      serverClient: usesServerClient(account),
    },
    serverClient,
    // The user's own calendar first.
    calendars: rows
      .filter((row) => items === null || items.has(row.id))
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
      .map(({ id, name, color, isPrimary, writable, selected }) => ({ id, name, color, isPrimary, writable: writable && canWrite(id), selected })),
  };
}

export interface EventView {
  id: string;
  calendarId: string;
  title: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  /** ISO date-times. For all-day events use startDate/endDate instead. */
  start: string;
  end: string;
  startDate: string | null;
  endDate: string | null;
  recurring: boolean;
  htmlLink: string | null;
  /** Google event color id, or null for the calendar color. */
  colorId: string | null;
}

function toView(row: typeof events.$inferSelect): EventView {
  return {
    id: row.id,
    calendarId: row.calendarId,
    title: row.title,
    description: row.description,
    location: row.location,
    allDay: row.allDay,
    start: row.startAt.toISOString(),
    end: row.endAt.toISOString(),
    startDate: row.startDate,
    endDate: row.endDate,
    recurring: row.recurringEventId !== null,
    htmlLink: row.htmlLink,
    colorId: row.colorId,
  };
}

/** Events of the user's selected calendars that overlap [from, to). `items`: only these calendar ids (null = all). */
export async function listEventsInRange(db: Database, userId: string, from: Date, to: Date, items: ReadonlySet<string> | null = null): Promise<EventView[]> {
  if (items !== null && items.size === 0) return [];
  const rows = await db
    .select({ event: events })
    .from(events)
    .innerJoin(calendars, eq(events.calendarId, calendars.id))
    .where(and(eq(calendars.userId, userId), eq(calendars.selected, true), lt(events.startAt, to), gt(events.endAt, from), ...(items === null ? [] : [inArray(calendars.id, [...items])])))
    .orderBy(asc(events.startAt));
  return rows.map((row) => toView(row.event));
}

export async function setCalendarSelected(db: Database, userId: string, calendarId: string, selected: boolean): Promise<boolean> {
  const updated = await db
    .update(calendars)
    .set({ selected, ...(selected ? { fullSyncAt: null } : {}) })
    .where(and(eq(calendars.id, calendarId), eq(calendars.userId, userId)))
    .returning({ id: calendars.id });
  return updated.length > 0;
}

// ----- writing (Google first, then the local copy) -----

export class CalendarWriteError extends Error {
  constructor(readonly code: "not_connected" | "not_found" | "read_only") {
    super(code);
  }
}

/**
 * `allow` decides per calendar whether the caller may write there (item-level shares). A calendar
 * the caller may not write to is reported as "not_found", like one that does not exist.
 */
export type CalendarGuard = (calendarId: string) => boolean;

async function writableContext(db: Database, userId: string, calendarId: string, allow?: CalendarGuard) {
  if (allow && !allow(calendarId)) throw new CalendarWriteError("not_found");
  const account = await getAccount(db, userId);
  // "error" is a failed sync that is being retried; writing still works and a good token
  // sets the account back to connected. Only an authorization Google refused stops writes.
  if (!account || account.status === "needs_auth" || !account.refreshTokenEnc) throw new CalendarWriteError("not_connected");
  const [calendar] = await db.select().from(calendars).where(and(eq(calendars.id, calendarId), eq(calendars.userId, userId))).limit(1);
  if (!calendar) throw new CalendarWriteError("not_found");
  if (!calendar.writable) throw new CalendarWriteError("read_only");
  return { account, calendar, token: await accessToken(db, account) };
}

export async function createCalendarEvent(db: Database, userId: string, calendarId: string, input: EventInput, allow?: CalendarGuard): Promise<void> {
  const { calendar, token } = await writableContext(db, userId, calendarId, allow);
  const created = await createEvent(token, calendar.googleId, toGoogleEvent(input, timeZone()));
  if (input.recurrence && input.recurrence !== "none") {
    // A new series: fetch its occurrences.
    await syncCalendar(db, token, calendar, true);
  } else {
    await applyEvents(db, calendar.id, [created]);
  }
}

/** "this" changes one occurrence; "all" changes the whole recurring series. */
export type EditScope = "this" | "all";

async function eventContext(db: Database, userId: string, eventId: string, allow?: CalendarGuard) {
  const [row] = await db
    .select({ event: events })
    .from(events)
    .innerJoin(calendars, eq(events.calendarId, calendars.id))
    .where(and(eq(events.id, eventId), eq(calendars.userId, userId)))
    .limit(1);
  if (!row) throw new CalendarWriteError("not_found");
  return { event: row.event, ...(await writableContext(db, userId, row.event.calendarId, allow)) };
}

export async function updateCalendarEvent(db: Database, userId: string, eventId: string, input: EventInput, scope: EditScope, allow?: CalendarGuard): Promise<void> {
  const { event, calendar, token } = await eventContext(db, userId, eventId, allow);
  if (scope === "all" && event.recurringEventId) {
    // For a whole series only the text changes: moving every occurrence to this
    // occurrence's date would be wrong.
    const { summary, description, location, colorId } = toGoogleEvent(input, timeZone());
    await patchEvent(token, calendar.googleId, event.recurringEventId, {
      summary,
      description,
      location,
      ...(colorId === undefined ? {} : { colorId }),
    });
    await syncCalendar(db, token, calendar, true);
    return;
  }
  const { recurrence: _ignored, ...body } = toGoogleEvent(input, timeZone());
  await applyEvents(db, calendar.id, [await patchEvent(token, calendar.googleId, event.googleId, body)]);
}

export async function deleteCalendarEvent(db: Database, userId: string, eventId: string, scope: EditScope, allow?: CalendarGuard): Promise<void> {
  const { event, calendar, token } = await eventContext(db, userId, eventId, allow);
  if (scope === "all" && event.recurringEventId) {
    await deleteEvent(token, calendar.googleId, event.recurringEventId);
    await db.delete(events).where(and(eq(events.calendarId, calendar.id), eq(events.recurringEventId, event.recurringEventId)));
    return;
  }
  await deleteEvent(token, calendar.googleId, event.googleId);
  await db.delete(events).where(eq(events.id, event.id));
}
