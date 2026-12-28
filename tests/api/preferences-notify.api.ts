import { schema } from "@panel/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_NOTIFICATION_PREFS, NAV_ITEMS } from "../../packages/core/src/preferences";
import { Client, connect, seedUser, signIn } from "./helpers";

/** Bottom bar, notification settings, web push subscriptions and upcoming reminders (ADR-029). */
const db = connect();
let admin: Client;
let member: Client;
let other: Client;
let ids: { admin: string; member: string; other: string };

beforeAll(async () => {
  const [a, m, o] = [await seedUser(db.db, "NotifyAdmin", "admin"), await seedUser(db.db, "NotifyMember"), await seedUser(db.db, "NotifyOther")];
  ids = { admin: a.id, member: m.id, other: o.id };
  [admin, member, other] = [await signIn(a.email), await signIn(m.email), await signIn(o.email)];
});
afterAll(async () => {
  await db.pool.end();
});

const NAV = "/api/v1/me/navigation";
const SETTINGS = "/api/v1/me/notifications";
const PUSH = "/api/v1/me/web-push";
const UPCOMING = "/api/v1/notifications/upcoming";

it("needs a signed-in user everywhere", async () => {
  const nobody = new Client();
  for (const path of [NAV, SETTINGS, UPCOMING]) expect((await nobody.get(path)).status).toBe(401);
  expect((await nobody.put(NAV, { order: [], hidden: [] })).status).toBe(401);
  expect((await nobody.put(SETTINGS, DEFAULT_NOTIFICATION_PREFS)).status).toBe(401);
  expect((await nobody.put(PUSH, {})).status).toBe(401);
  expect((await nobody.delete(PUSH, { endpoint: "x" })).status).toBe(401);
});

describe("bottom bar", () => {
  it("starts with the default, and offers members no admin pages", async () => {
    const forAdmin = await admin.get(NAV);
    expect(forAdmin.status).toBe(200);
    expect(forAdmin.body.order).toEqual([...NAV_ITEMS]);
    expect([...forAdmin.body.available].sort()).toEqual([...NAV_ITEMS].sort());
    const forMember = await member.get(NAV);
    expect(forMember.body.available).toContain("settings");
    for (const item of ["server", "apps", "admin"]) expect(forMember.body.available).not.toContain(item);
  });

  it("saves per user, never hides Settings, and goes back to the default", async () => {
    const saved = await member.put(NAV, { order: ["nutrition", "home"], hidden: ["finance", "settings"] });
    expect(saved.status).toBe(200);
    expect(saved.body.hidden).toEqual(["finance"]);
    expect(saved.body.order.indexOf("nutrition")).toBeLessThan(saved.body.order.indexOf("home"));
    expect((await member.get(NAV)).body).toEqual(saved.body);
    expect((await other.get(NAV)).body.hidden).toEqual([]);
    expect((await member.put(NAV, { order: [], hidden: [] })).body).toMatchObject({ order: [...NAV_ITEMS], hidden: [] });
  });

  it("refuses unknown items", async () => {
    expect((await member.put(NAV, { order: ["gone"], hidden: [] })).status).toBe(400);
    expect((await member.put(NAV, { order: [] })).status).toBe(400);
  });
});

describe("notification settings", () => {
  it("answers with the settings, what is missing and the push key", async () => {
    const { status, body } = await member.get(SETTINGS);
    expect(status).toBe(200);
    expect(body.prefs).toEqual(DEFAULT_NOTIFICATION_PREFS);
    expect(body.sources).toMatchObject({ meals: { available: true, reason: null }, calendar: { available: false, reason: "google_not_connected" }, serverDisk: { available: false, reason: "admin_only" }, printerFailed: { available: false, reason: "printer_not_connected" } });
    expect(Buffer.from(body.webPushKey, "base64url")).toHaveLength(65);
    expect(body.webPushActive).toBe(false);
    const again = await admin.get(SETTINGS);
    expect(again.body.webPushKey).toBe(body.webPushKey);
    expect(again.body.sources.serverDisk.available).toBe(true);
  });

  it("saves the whole settings for this user only, and refuses values that are not offered", async () => {
    const prefs = { ...DEFAULT_NOTIFICATION_PREFS, calendar: { enabled: true, leadMinutes: 60 }, tasks: { enabled: true, daysBefore: 7, time: "08:15" } };
    expect((await member.put(SETTINGS, prefs)).body.prefs).toEqual(prefs);
    expect((await member.get(SETTINGS)).body.prefs).toEqual(prefs);
    expect((await other.get(SETTINGS)).body.prefs).toEqual(DEFAULT_NOTIFICATION_PREFS);
    for (const bad of [
      { ...prefs, calendar: { enabled: true, leadMinutes: 7 } },
      { ...prefs, tasks: { ...prefs.tasks, time: "24:00" } },
      { ...prefs, extra: true },
      { enabled: true },
    ]) {
      expect((await member.put(SETTINGS, bad)).status).toBe(400);
    }
  });
});

describe("web push", () => {
  const keys = { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") };
  const endpoint = "https://fcm.googleapis.com/fcm/send/api-test";

  it("takes only push services, over https, with real keys", async () => {
    for (const bad of ["http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://example.com/x"]) expect((await member.put(PUSH, { endpoint: bad, keys })).status).toBe(400);
    expect((await member.put(PUSH, { endpoint, keys: { p256dh: "x", auth: "y" } })).status).toBe(400);
  });

  it("belongs to the session: others cannot remove it, signing out does", async () => {
    expect((await member.put(PUSH, { endpoint, expirationTime: null, keys })).status).toBe(200);
    expect((await member.put(PUSH, { endpoint, keys })).status).toBe(200);
    expect((await member.get(SETTINGS)).body.webPushActive).toBe(true);
    expect((await other.get(SETTINGS)).body.webPushActive).toBe(false);
    const rows = async () => (await db.db.select().from(schema.webPushSubscriptions)).filter((row) => row.endpoint === endpoint);
    expect((await other.delete(PUSH, { endpoint })).status).toBe(200);
    expect((await rows()).map((row) => row.userId)).toEqual([ids.member]);
    expect((await member.delete(PUSH, { endpoint })).status).toBe(200);
    expect(await rows()).toHaveLength(0);

    await member.put(PUSH, { endpoint, keys });
    expect((await member.post("/api/auth/sign-out")).status).toBe(200);
    expect(await rows()).toHaveLength(0);
    member = await signIn("notifymember@example.test");
  });
});

describe("upcoming reminders", () => {
  it("lists the caller's own reminders, drops a logged meal, and stops with the master switch", async () => {
    const meals = { enabled: true, times: { breakfast: "09:00", lunch: "14:00", dinner: "20:30", snack: null } };
    await member.put(SETTINGS, { ...DEFAULT_NOTIFICATION_PREFS, meals });
    const first = await member.get(UPCOMING);
    expect(first.status).toBe(200);
    expect(first.body.pushEnabled).toBe(true);
    // 36 hours hold four or five of three meals a day, one more within the ten minutes after a reminder.
    expect(first.body.items.length).toBeGreaterThanOrEqual(4);
    const item = first.body.items.at(-1);
    expect(item).toMatchObject({ key: `nutrition:meal:${item.day}:${item.meal}`, kind: "nutrition.mealReminder", params: { meal: item.meal }, link: "/nutrition" });
    expect(Date.parse(item.at)).toBeGreaterThan(Date.parse(first.body.now));
    expect((await other.get(UPCOMING)).body.items).toEqual([]);

    await db.db.insert(schema.nutritionEntries).values({ userId: ids.member, day: item.day, meal: item.meal, name: "Egg", amount: 1, unit: "unit", calories: 70 });
    expect((await member.get(UPCOMING)).body.items.map((i: { key: string }) => i.key)).not.toContain(item.key);

    await member.put(SETTINGS, { ...DEFAULT_NOTIFICATION_PREFS, enabled: false, meals });
    expect((await member.get(UPCOMING)).body).toMatchObject({ pushEnabled: false, items: [] });
  });

  it("a notification carries the same key", async () => {
    await db.db.insert(schema.notifications).values({ userId: ids.other, module: "nutrition", kind: "nutrition.mealReminder", params: { meal: "lunch" }, dedupeKey: "nutrition:meal:2026-01-01:lunch" });
    expect((await other.get("/api/v1/notifications")).body.notifications[0].key).toBe("nutrition:meal:2026-01-01:lunch");
  });
});
