import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindOAuthState, consumeOAuthHandoff, createOAuthHandoff, HANDOFF_TTL_MS, takeOAuthState } from "./calendar-handoff";

const suite = testDatabaseUrl ? describe : describe.skip;

suite("Google-link hand-off (real database)", () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase();
  }, 60_000);
  afterAll(async () => {
    await t?.drop();
  });

  it("works once and only for a short time", async () => {
    const token = await createOAuthHandoff(t.db, { userId: "u1", ownerId: "o1" });
    expect(await consumeOAuthHandoff(t.db, token)).toEqual({ userId: "u1", ownerId: "o1" });
    expect(await consumeOAuthHandoff(t.db, token)).toBeNull();
    const late = await createOAuthHandoff(t.db, { userId: "u1", ownerId: "o1" });
    expect(await consumeOAuthHandoff(t.db, late, new Date(Date.now() + HANDOFF_TTL_MS + 1000))).toBeNull();
    expect(await consumeOAuthHandoff(t.db, "short")).toBeNull();
  });

  it("stores only hashes", async () => {
    const token = await createOAuthHandoff(t.db, { userId: "u2", ownerId: "u2" });
    await bindOAuthState(t.db, "state-abc", "u2");
    const rows = await t.db.select().from(schema.verification);
    expect(rows.some((r) => r.identifier.includes(token) || r.identifier.includes("state-abc"))).toBe(false);
  });

  it("binds a state to a user, once", async () => {
    await bindOAuthState(t.db, "state-xyz", "u3");
    expect(await takeOAuthState(t.db, "state-other")).toBeNull();
    expect(await takeOAuthState(t.db, "state-xyz")).toBe("u3");
    expect(await takeOAuthState(t.db, "state-xyz")).toBeNull();
  });
});
