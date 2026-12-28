import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { eq } from "drizzle-orm";
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey } from "./crypto";
import { FakeHa, state } from "./home-assistant/fake-ha.testutil";
import { saveConnection } from "./home-assistant/store";
import { createNotification, markAllRead } from "./notifications";
import { DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from "./preferences";
import { getNavPrefs, notificationSources, saveNavPrefs, saveNotificationPrefs } from "./preferences-store";
import { checkPrinters } from "./printer/alerts";
import { P, printerStates } from "./printer/fixtures.testutil";
import { savePrinterSettings } from "./printer/store";
import { deliverPushes } from "./push-outbox";
import { sendDueReminders, upcomingReminders } from "./reminders-store";
import { sendServerAlerts } from "./server-alerts";
import type { Problem } from "./server-metrics";
import { startFakeGoogle, type FakeGoogle } from "./testing/fake-google";
import { saveSubscription, vapidKeys } from "./web-push";
import { saveOAuthClient, completeAuthorization } from "./calendar-store";
import { invalidateTasksCache } from "./tasks-store";

// Needs a real Postgres (TEST_DATABASE_URL). Skipped otherwise; CI always sets it.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("notifications", () => {
  let t: TestDatabase;
  let count = 0;
  const TZ = "Asia/Jerusalem";
  const { notifications } = schema;

  beforeAll(async () => {
    process.env.APP_ENCRYPTION_KEY = generateKey();
    t = await createTestDatabase();
  }, 60_000);
  afterAll(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    // Every test starts with its own people: the jobs look at all users.
    await t.db.delete(schema.user);
    await t.db.delete(schema.systemState);
  });

  async function person(prefs: Partial<NotificationPrefs> | null = null, role: "admin" | "member" = "member", extra: Partial<typeof schema.user.$inferInsert> = {}) {
    const id = `user-${++count}`;
    await t.db.insert(schema.user).values({ id, name: id, email: `${id}@example.test`, role, ...extra });
    if (prefs) await saveNotificationPrefs(t.db, id, { ...DEFAULT_NOTIFICATION_PREFS, ...prefs });
    return id;
  }
  const mine = (userId: string) => t.db.select().from(notifications).where(eq(notifications.userId, userId));
  const send = (iso: string) => sendDueReminders(t.db, { now: new Date(iso), timeZone: TZ });

  describe("settings", () => {
    it("keeps each person's bar apart, and stores the default as nothing", async () => {
      const [a, b] = [await person(), await person()];
      await saveNavPrefs(t.db, a, { order: ["nutrition"], hidden: ["finance", "settings"] });
      expect((await getNavPrefs(t.db, a)).hidden).toEqual(["finance"]);
      expect((await getNavPrefs(t.db, b)).hidden).toEqual([]);
      await saveNavPrefs(t.db, a, { order: [], hidden: [] });
      const [row] = await t.db.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, a));
      expect(row!.navigation).toBeNull();
    });
    it("says why a type is not available", async () => {
      const id = await person();
      expect(await notificationSources(t.db, { id, isAdmin: false })).toEqual({
        meals: { available: true, reason: null },
        calendar: { available: false, reason: "google_not_connected" },
        tasks: { available: false, reason: "google_not_connected" },
        serverContainers: { available: false, reason: "admin_only" },
        serverDisk: { available: false, reason: "admin_only" },
        printerFinished: { available: false, reason: "printer_not_connected" },
        printerFailed: { available: false, reason: "printer_not_connected" },
      });
    });
  });

  describe("reminders", () => {
    const meals = { meals: { enabled: true, times: { breakfast: "09:00", lunch: "14:00", dinner: null, snack: null } } };

    it("sends a meal reminder once: after it was read, twice at the same moment, and after a missed minute", async () => {
      const id = await person(meals);
      expect(await send("2026-12-28T06:59:00Z")).toBe(0);
      const sent = await Promise.all([send("2026-12-28T07:02:00Z"), send("2026-12-28T07:02:00Z"), send("2026-12-28T07:02:00Z")]);
      expect(sent.sort()).toEqual([0, 0, 1]);
      await markAllRead(t.db, id);
      expect(await send("2026-12-28T07:03:00Z")).toBe(0);
      expect(await mine(id)).toMatchObject([{ kind: "nutrition.mealReminder", params: { meal: "breakfast" }, dedupeKey: "nutrition:meal:2026-12-28:breakfast", link: "/nutrition" }]);
    });

    it("is silent for a logged meal, and only for the person who logged it", async () => {
      const [logged, other] = [await person(meals), await person(meals)];
      await t.db.insert(schema.nutritionEntries).values({ userId: logged, day: "2026-12-28", meal: "breakfast", name: "Egg", amount: 1, unit: "unit", calories: 70 });
      await send("2026-12-28T07:00:00Z");
      expect(await mine(logged)).toHaveLength(0);
      expect(await mine(other)).toHaveLength(1);
    });

    async function calendar(userId: string, selected = true) {
      const [account] = await t.db.insert(schema.calendarAccounts).values({ userId, clientIdEnc: "x", clientSecretEnc: "x", redirectUri: "https://x.test", refreshTokenEnc: "x", status: "connected" }).onConflictDoUpdate({ target: schema.calendarAccounts.userId, set: { status: "connected" } }).returning();
      const [row] = await t.db.insert(schema.calendars).values({ accountId: account!.id, userId, googleId: `cal-${++count}`, name: "c", selected }).returning();
      return row!.id;
    }
    const event = (calendarId: string, googleId: string, start: string, over: Partial<typeof schema.calendarEvents.$inferInsert> = {}) =>
      t.db.insert(schema.calendarEvents).values({ calendarId, googleId, title: googleId, startAt: new Date(start), endAt: new Date(Date.parse(start) + 3_600_000), ...over });

    it("reminds of events of the person's shown calendars, again when moved, not again after a full sync", async () => {
      const on = { calendar: { enabled: true, leadMinutes: 30 } };
      const [id, other] = [await person(on), await person(on)];
      const [shown, hidden] = [await calendar(id), await calendar(id, false)];
      await event(shown, "meeting", "2026-12-28T10:00:00Z");
      await event(shown, "holiday", "2026-12-28T10:00:00Z", { allDay: true });
      await event(hidden, "hidden", "2026-12-28T10:00:00Z");
      await send("2026-12-28T09:30:20Z");
      expect((await mine(id)).map((n) => n.params)).toEqual([{ title: "meeting", at: "2026-12-28T10:00:00.000Z", minutes: 30 }]);
      expect(await mine(other)).toHaveLength(0);

      // A full sync deletes and inserts the rows, so their own ids change.
      await t.db.delete(schema.calendarEvents).where(eq(schema.calendarEvents.googleId, "meeting"));
      await event(shown, "meeting", "2026-12-28T10:00:00Z");
      expect(await send("2026-12-28T09:32:00Z")).toBe(0);

      await t.db.update(schema.calendarEvents).set({ startAt: new Date("2026-12-28T11:00:00Z") }).where(eq(schema.calendarEvents.googleId, "meeting"));
      expect(await send("2026-12-28T10:30:00Z")).toBe(1);
    });

    it("upcoming: same keys as the worker, still there while the alarm rings, gone once logged or sent early", async () => {
      const id = await person({ ...meals, calendar: { enabled: true, leadMinutes: 60 } });
      const upcoming = async (iso: string) => (await upcomingReminders(t.db, id, { now: new Date(iso), timeZone: TZ })).items.map((item) => item.key);
      const breakfast = "nutrition:meal:2026-12-28:breakfast";
      expect(await upcoming("2026-12-28T06:00:00Z")).toEqual([breakfast, "nutrition:meal:2026-12-28:lunch", "nutrition:meal:2026-12-29:breakfast", "nutrition:meal:2026-12-29:lunch"]);
      expect((await upcoming("2026-12-28T07:00:05Z"))[0]).toBe(breakfast);
      expect((await upcoming("2026-12-28T07:10:05Z"))[0]).not.toBe(breakfast);
      await t.db.insert(schema.nutritionEntries).values({ userId: id, day: "2026-12-28", meal: "breakfast", name: "Egg", amount: 1, unit: "unit", calories: 70 });
      expect(await upcoming("2026-12-28T07:00:05Z")).not.toContain(breakfast);

      // The reminder went out with a long lead; a shorter one chosen later must not promise it again.
      const start = new Date(Date.now() + 3 * 3_600_000);
      start.setMilliseconds(0);
      await event(await calendar(id), "trip", start.toISOString());
      const key = `calendar:trip:${start.toISOString()}`;
      expect(await upcoming(new Date().toISOString())).toContain(key);
      await createNotification(t.db, { userId: id, module: "calendar", kind: "calendar.eventSoon", dedupeKey: key, once: true });
      expect(await upcoming(new Date().toISOString())).not.toContain(key);
      expect((await upcomingReminders(t.db, id, { now: new Date(), timeZone: TZ })).enabled).toBe(true);
    });

    describe("tasks", () => {
      let google: FakeGoogle;
      beforeAll(async () => {
        google = await startFakeGoogle(0);
        process.env.GOOGLE_API_BASE_URL = google.url;
        process.env.GOOGLE_OAUTH_TOKEN_URL = `${google.url}/token`;
        google.lists.splice(0, google.lists.length, { id: "l1", title: "Home", updated: "2026-01-01T00:00:00Z" });
        const base = { status: "needsAction" as const, updated: "2026-01-01T00:00:00Z" };
        google.tasks.set("l1", [
          { ...base, id: "due", title: "Pay rent", due: "2026-12-29T00:00:00.000Z" },
          { ...base, id: "later", title: "Later", due: "2026-12-31T00:00:00.000Z" },
          { ...base, id: "undated", title: "Undated" },
          { ...base, id: "done", title: "Done", status: "completed", due: "2026-12-29T00:00:00.000Z" },
        ]);
      });
      afterAll(async () => {
        await google.close();
        delete process.env.GOOGLE_API_BASE_URL;
        delete process.env.GOOGLE_OAUTH_TOKEN_URL;
      });

      it("asks Google only at the reminder time, tries again after an error, and tells once", async () => {
        const id = await person({ tasks: { enabled: true, daysBefore: 1, time: "18:00" } });
        await saveOAuthClient(t.db, id, { clientId: "a", clientSecret: "b", redirectUri: "https://x.test/cb" });
        await completeAuthorization(t.db, id, "good-code");
        google.requests.length = 0;
        await send("2026-12-28T15:59:00Z");
        expect(google.requests).toHaveLength(0);

        google.failWithServerError = 1;
        expect(await send("2026-12-28T16:00:00Z")).toBe(0);
        expect(google.requests.length).toBeGreaterThan(0);
        invalidateTasksCache(id);
        expect(await send("2026-12-28T16:01:00Z")).toBe(1);
        expect(await mine(id)).toMatchObject([{ kind: "tasks.due", params: { title: "Pay rent", daysBefore: 1 }, dedupeKey: "tasks:l1:due:2026-12-29", link: "/tasks" }]);

        invalidateTasksCache(id);
        google.requests.length = 0;
        await send("2026-12-28T16:02:00Z");
        expect(google.requests).toHaveLength(0);

        await t.db.update(notifications).set({ createdAt: new Date("2026-12-28T16:01:00Z") });
        // Google away: the phone keeps the alarms of the last good answer.
        const upcoming = async () => (await upcomingReminders(t.db, id, { now: new Date("2026-12-28T10:00:00Z"), timeZone: TZ })).items.map((i) => i.key);
        expect(await upcoming()).toEqual(["tasks:l1:due:2026-12-29"]);
        invalidateTasksCache(id);
        google.failWithServerError = 5;
        expect(await upcoming()).toEqual(["tasks:l1:due:2026-12-29"]);
        google.failWithServerError = 0;
      });
    });
  });

  it("server alerts go to the admins who want them", async () => {
    const problems: Problem[] = [
      { key: "exited:web", kind: "server.containerExited", severity: "critical", params: { name: "web", code: 1 }, link: "/server/web" },
      { key: "disk:data", kind: "server.diskFull", severity: "warning", params: { label: "data", pct: 91 }, link: "/server" },
    ];
    const ids = {
      never: await person(null, "admin"),
      noDisk: await person({ serverDisk: { enabled: false } }, "admin"),
      noContainers: await person({ serverContainers: { enabled: false } }, "admin"),
      off: await person({ enabled: false }, "admin"),
      member: await person({}, "member"),
    };
    await sendServerAlerts(t.db, problems);
    await sendServerAlerts(t.db, problems);
    const kinds = async (id: string) => (await mine(id)).map((n) => n.kind).sort();
    expect(await kinds(ids.never)).toEqual(["server.containerExited", "server.diskFull"]);
    expect(await kinds(ids.noDisk)).toEqual(["server.containerExited"]);
    expect(await kinds(ids.noContainers)).toEqual(["server.diskFull"]);
    expect(await kinds(ids.off)).toEqual([]);
    expect(await kinds(ids.member)).toEqual([]);
  });

  describe("printer", () => {
    let ha: FakeHa;
    beforeAll(async () => {
      ha = new FakeHa();
      await ha.start();
    });
    afterAll(() => ha.stop());

    async function owner(prefs: Partial<NotificationPrefs> | null = null) {
      const id = await person(prefs);
      ha.history = [];
      ha.states = printerStates({ status: "running" });
      await saveConnection(t.db, id, { url: ha.url, token: ha.token });
      expect((await savePrinterSettings(t.db, id, P)).ok).toBe(true);
      return id;
    }
    let clock = Date.parse("2026-12-28T10:00:00Z");
    /** The printer's state a minute later, as the worker sees it. */
    const minute = (status: string) => {
      ha.states = printerStates({ status }).map((s) => ({ ...s, last_changed: new Date(clock).toISOString() }));
      return checkPrinters(t.db, new Date((clock += 60_000)));
    };

    it("tells about a finished print once, not at first sight and not for an outage", async () => {
      const id = await owner();
      await minute("finish");
      expect(await mine(id)).toHaveLength(0);
      for (const status of ["running", "unavailable", "running", "pause", "running"]) await minute(status);
      const states = ha.states;
      ha.token = "another-token";
      await minute("finish");
      expect(await mine(id)).toHaveLength(0);
      ha.token = "test-token-aaaaaaaaaaaaaaaaaaaa";
      ha.states = states;
      await minute("finish");
      await minute("finish");
      expect(await mine(id)).toMatchObject([{ kind: "printer.finished", params: { name: "benchy.gcode.3mf" }, link: "/printer" }]);
      expect(ha.serviceCalls).toHaveLength(0);
    });

    it("tells about a failure, but not when the user stopped the print or switched the type off", async () => {
      const id = await owner();
      await minute("running");
      await minute("failed");
      expect((await mine(id)).map((n) => n.kind)).toEqual(["printer.failed"]);
      await minute("running");
      ha.history = [state(`binary_sensor.${P}_print_error`, "on", { code: "0300_400C", error: "The task was canceled." }), state(`binary_sensor.${P}_print_error`, "off")];
      await minute("failed");
      expect(await mine(id)).toHaveLength(1);

      await saveNotificationPrefs(t.db, id, { ...DEFAULT_NOTIFICATION_PREFS, printerFinished: { enabled: false } });
      await minute("running");
      await minute("finish");
      expect(await mine(id)).toHaveLength(1);
    });

    it("switching alerts back on does not report an old print", async () => {
      const id = await owner();
      await minute("running");
      await saveNotificationPrefs(t.db, id, { ...DEFAULT_NOTIFICATION_PREFS, enabled: false });
      await minute("finish");
      await saveNotificationPrefs(t.db, id, DEFAULT_NOTIFICATION_PREFS);
      await minute("finish");
      expect(await mine(id)).toHaveLength(0);
    });
  });

  describe("web push", () => {
    let service: Server;
    let url = "";
    let answer: (path: string) => number = () => 201;
    const received: { path: string; headers: Record<string, unknown>; body: Buffer }[] = [];
    // The local fake push service is not on the list of hosts; only these tests let it through.
    const local = { allowEndpoint: (endpoint: string) => endpoint.startsWith(url), timeZone: TZ };

    beforeAll(async () => {
      service = createServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        received.push({ path: req.url!, headers: req.headers, body: Buffer.concat(chunks) });
        res.writeHead(answer(req.url!)).end();
      });
      await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
      url = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
    });
    afterAll(() => new Promise((resolve) => service.close(resolve)));
    beforeEach(() => {
      received.length = 0;
      answer = () => 201;
    });

    /** A browser: its keys, and what it makes of an encrypted body (RFC 8188 / 8291). */
    async function browser(userId: string, name: string, expiresAt = new Date(Date.now() + 3_600_000)) {
      const ecdh = createECDH("prime256v1");
      const publicKey = ecdh.generateKeys();
      const auth = randomBytes(16);
      const sessionId = `session-${name}-${++count}`;
      await t.db.insert(schema.session).values({ id: sessionId, token: sessionId, userId, expiresAt });
      await saveSubscription(t.db, { userId, sessionId }, { endpoint: `${url}/${name}`, keys: { p256dh: publicKey.toString("base64url"), auth: auth.toString("base64url") } });
      const read = (body: Buffer) => {
        const salt = body.subarray(0, 16);
        const serverKey = body.subarray(21, 21 + body[20]!);
        const data = body.subarray(21 + body[20]!);
        const derive = (key: Buffer, s: Buffer, info: Buffer | string, length: number) => Buffer.from(hkdfSync("sha256", key, s, info, length));
        const ikm = derive(ecdh.computeSecret(serverKey), auth, Buffer.concat([Buffer.from("WebPush: info\0"), publicKey, serverKey]), 32);
        const decipher = createDecipheriv("aes-128-gcm", derive(ikm, salt, "Content-Encoding: aes128gcm\0", 16), derive(ikm, salt, "Content-Encoding: nonce\0", 12));
        decipher.setAuthTag(data.subarray(-16));
        const plain = Buffer.concat([decipher.update(data.subarray(0, -16)), decipher.final()]).toString("utf8");
        return JSON.parse(plain.slice(0, plain.lastIndexOf("\u0002"))) as Record<string, string>;
      };
      return { sessionId, read };
    }
    const subscriptions = () => t.db.select().from(schema.webPushSubscriptions);
    const notify = (userId: string, over: Partial<Parameters<typeof createNotification>[1]> = {}) => createNotification(t.db, { userId, module: "printer", kind: "printer.finished", params: { name: "benchy" }, link: "/printer", ...over });

    it("makes one key pair, even when two processes ask at once, and stores the private half encrypted", async () => {
      const pairs = await Promise.all([vapidKeys(t.db), vapidKeys(t.db), vapidKeys(t.db)]);
      expect(new Set(pairs.map((p) => p.publicKey + p.privateKey)).size).toBe(1);
      const [row] = await t.db.select().from(schema.systemState).where(eq(schema.systemState.key, "webPush.vapid"));
      expect(JSON.stringify(row!.value)).not.toContain(pairs[0]!.privateKey);
    });

    it("sends nothing old on the first run, then each new row once, encrypted, in the person's language", async () => {
      const [hebrew, english] = [await person(null, "member", { locale: "he" }), await person(null, "member", { locale: "en" })];
      const [first, second] = [await browser(hebrew, "he"), await browser(english, "en")];
      await notify(hebrew);
      await deliverPushes(t.db, local);
      expect(received).toHaveLength(0);

      await notify(hebrew);
      await notify(english, { kind: "calendar.eventSoon", module: "calendar", link: "/calendar", params: { title: "Dentist", at: new Date().toISOString(), minutes: 0 }, dedupeKey: "calendar:x" });
      expect(await deliverPushes(t.db, local)).toEqual({ sent: 2, failed: 0, gone: 0 });
      expect(await deliverPushes(t.db, local)).toEqual({ sent: 0, failed: 0, gone: 0 });
      const [he, en] = ["/he", "/en"].map((path) => received.find((r) => r.path === path)!);
      expect(first.read(he!.body)).toMatchObject({ title: "מדפסת תלת-ממד", body: "ההדפסה הסתיימה: \u2068benchy\u2069", link: "/printer", dir: "rtl", lang: "he" });
      expect(second.read(en!.body)).toMatchObject({ title: "Calendar", link: "/calendar", tag: "calendar:x", dir: "ltr", lang: "en" });

      // The signature a push service checks against the public key the browser subscribed with.
      const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(String(he!.headers.authorization))!;
      const [head, claims, signature] = jwt!.split(".") as [string, string, string];
      const point = Buffer.from(k!, "base64url");
      const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") } });
      expect(k).toBe((await vapidKeys(t.db)).publicKey);
      expect(verify("sha256", Buffer.from(`${head}.${claims}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
      expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({ aud: url });
    });

    it("stays quiet with the master switch off, after sign-out, for a read row and for an expired session", async () => {
      await deliverPushes(t.db, local);
      const off = await person({ enabled: false });
      const left = await person();
      const reader = await person();
      const expired = await person();
      await browser(off, "off");
      const { sessionId } = await browser(left, "left");
      await browser(reader, "reader");
      await browser(expired, "expired", new Date(Date.now() - 1000));
      await t.db.delete(schema.session).where(eq(schema.session.id, sessionId));
      for (const id of [off, left, reader, expired]) await notify(id);
      await markAllRead(t.db, reader);
      await deliverPushes(t.db, local);
      expect(received).toHaveLength(0);
    });

    it("forgets a browser that is gone, keeps one whose push service has trouble", async () => {
      await deliverPushes(t.db, local);
      const id = await person();
      await browser(id, "gone");
      await browser(id, "busy");
      await browser(id, "fine");
      answer = (path) => (path === "/gone" ? 410 : path === "/busy" ? 503 : 201);
      await notify(id);
      expect(await deliverPushes(t.db, local)).toEqual({ sent: 1, failed: 1, gone: 1 });
      expect((await subscriptions()).map((s) => new URL(s.endpoint).pathname).sort()).toEqual(["/busy", "/fine"]);
    });

    it("never posts to a host that is not a push service", async () => {
      await deliverPushes(t.db, local);
      const id = await person();
      await browser(id, "local");
      await notify(id);
      expect(await deliverPushes(t.db, { timeZone: TZ })).toEqual({ sent: 0, failed: 0, gone: 1 });
      expect(received).toHaveLength(0);
    });

    it("a browser belongs to whoever signed in last", async () => {
      const [a, b] = [await person(), await person()];
      await browser(a, "shared");
      await browser(b, "shared");
      expect((await subscriptions()).map((s) => s.userId)).toEqual([b]);
    });
  });
});
