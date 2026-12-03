import { describe, expect, it } from "vitest";
import { buildAuthUrl, fromGoogleEvent, GoogleError, syncWindow, toGoogleEvent } from "./google-calendar";

describe("buildAuthUrl", () => {
  it("asks for offline access with the narrow calendar and tasks scopes", () => {
    const url = new URL(buildAuthUrl({ clientId: "id-1", clientSecret: "s", redirectUri: "https://panel.example/cb" }, "state-1"));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe("id-1");
    expect(url.searchParams.get("redirect_uri")).toBe("https://panel.example/cb");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("state")).toBe("state-1");
    expect(url.searchParams.get("scope")).toBe(
      "https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/tasks",
    );
    expect(url.search).not.toContain("s=");
  });
});

describe("fromGoogleEvent", () => {
  it("maps a timed event", () => {
    const row = fromGoogleEvent({
      id: "e1",
      summary: "פגישה",
      location: "תל אביב",
      start: { dateTime: "2026-11-15T10:00:00+02:00" },
      end: { dateTime: "2026-11-15T11:30:00+02:00" },
      htmlLink: "https://calendar.google.com/x",
    });
    expect(row).toMatchObject({
      googleId: "e1",
      title: "פגישה",
      location: "תל אביב",
      description: null,
      allDay: false,
      startDate: null,
      endDate: null,
      recurringEventId: null,
      colorId: null,
    });
    expect(row?.startAt.toISOString()).toBe("2026-11-15T08:00:00.000Z");
    expect(row?.endAt.toISOString()).toBe("2026-11-15T09:30:00.000Z");
  });

  it("maps an all-day event, keeping the exclusive end date", () => {
    const row = fromGoogleEvent({ id: "e2", start: { date: "2026-11-15" }, end: { date: "2026-11-17" } });
    expect(row).toMatchObject({ allDay: true, title: "", startDate: "2026-11-15", endDate: "2026-11-17" });
    expect(row?.startAt.toISOString()).toBe("2026-11-15T00:00:00.000Z");
  });

  it("keeps the series id of a recurring occurrence", () => {
    const row = fromGoogleEvent({
      id: "series_20261115T080000Z",
      recurringEventId: "series",
      start: { dateTime: "2026-11-15T08:00:00Z" },
      end: { dateTime: "2026-11-15T09:00:00Z" },
    });
    expect(row?.recurringEventId).toBe("series");
  });

  it("drops cancelled and malformed events", () => {
    expect(fromGoogleEvent({ id: "x", status: "cancelled" })).toBeNull();
    expect(fromGoogleEvent({ id: "x", start: { dateTime: "nonsense" }, end: { dateTime: "2026-11-15T09:00:00Z" } })).toBeNull();
    expect(fromGoogleEvent({ id: "x", start: {}, end: {} })).toBeNull();
  });
});

describe("toGoogleEvent", () => {
  it("builds a timed event with the time zone", () => {
    expect(
      toGoogleEvent(
        { title: "רופא", allDay: false, start: "2026-11-15T10:00:00+02:00", end: "2026-11-15T11:00:00+02:00", location: null },
        "Asia/Jerusalem",
      ),
    ).toEqual({
      summary: "רופא",
      description: "",
      location: "",
      start: { dateTime: "2026-11-15T10:00:00+02:00", timeZone: "Asia/Jerusalem" },
      end: { dateTime: "2026-11-15T11:00:00+02:00", timeZone: "Asia/Jerusalem" },
    });
  });

  it("builds an all-day event with dates only", () => {
    const body = toGoogleEvent({ title: "חופשה", allDay: true, start: "2026-11-15", end: "2026-11-18" }, "Asia/Jerusalem");
    expect(body.start).toEqual({ date: "2026-11-15" });
    expect(body.end).toEqual({ date: "2026-11-18" });
  });

  it("sets, clears or leaves the event color", () => {
    const base = { title: "x", allDay: true, start: "2026-11-15", end: "2026-11-16" };
    expect(toGoogleEvent({ ...base, colorId: "11" }, "UTC").colorId).toBe("11");
    expect(toGoogleEvent({ ...base, colorId: null }, "UTC").colorId).toBeNull();
    expect(toGoogleEvent(base, "UTC")).not.toHaveProperty("colorId");
    expect(fromGoogleEvent({ id: "c", colorId: "7", start: { date: "2026-11-15" }, end: { date: "2026-11-16" } })?.colorId).toBe("7");
  });

  it("adds a recurrence rule only when asked", () => {
    const base = { title: "x", allDay: true, start: "2026-11-15", end: "2026-11-16" };
    expect(toGoogleEvent({ ...base, recurrence: "weekly" }, "UTC").recurrence).toEqual(["RRULE:FREQ=WEEKLY"]);
    expect(toGoogleEvent({ ...base, recurrence: "none" }, "UTC")).not.toHaveProperty("recurrence");
    expect(toGoogleEvent(base, "UTC")).not.toHaveProperty("recurrence");
  });
});

describe("GoogleError / syncWindow", () => {
  it("recognizes a revoked authorization", () => {
    expect(new GoogleError("x", 400, "invalid_grant").needsReauth).toBe(true);
    expect(new GoogleError("x", 401).needsReauth).toBe(true);
    expect(new GoogleError("x", 403, "rateLimitExceeded").needsReauth).toBe(false);
  });

  it("keeps 90 days back and 400 days ahead", () => {
    const { timeMin, timeMax } = syncWindow(new Date("2026-11-15T00:00:00Z"));
    expect(timeMin.toISOString()).toBe("2026-08-17T00:00:00.000Z");
    expect(timeMax.toISOString()).toBe("2027-12-20T00:00:00.000Z");
  });
});
