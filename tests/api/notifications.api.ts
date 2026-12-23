import { schema } from "@panel/db";
import { afterAll, expect, it } from "vitest";
import { connect, seedUser, signIn } from "./helpers";

const db = connect();
afterAll(async () => {
  await db.pool.end();
});

it("lists notifications in the contract's shape, and marks one and then all as read", async () => {
  const user = await seedUser(db.db, "NotifiedUser");
  await db.db.insert(schema.notifications).values([
    { userId: user.id, module: "shopping", kind: "shopping.itemsDue", params: { count: 1, names: "Milk" }, link: "/shopping" },
    { userId: user.id, module: "server", kind: "system.welcome" },
    { userId: user.id, module: "server", kind: "system.welcome" },
  ]);
  const client = await signIn(user.email);
  const first = await client.get("/api/v1/notifications");
  expect(first.status).toBe(200);
  // The Android app decodes `notifications` (required by the contract); without it the screen cannot open.
  expect(first.body.unread).toBe(3);
  expect(first.body.notifications).toHaveLength(3);
  expect(first.body.notifications[0]).toMatchObject({ id: expect.any(String), kind: expect.any(String), params: expect.any(Object), readAt: null, createdAt: expect.any(String) });

  expect((await client.post(`/api/v1/notifications/${first.body.notifications[0].id}/read`)).status).toBe(200);
  expect((await client.get("/api/v1/notifications")).body.unread).toBe(2);
  expect((await client.post("/api/v1/notifications/read-all")).status).toBe(200);
  expect((await client.get("/api/v1/notifications")).body.unread).toBe(0);
});
