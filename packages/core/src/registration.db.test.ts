import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getRegistrationMode, setRegistrationMode } from "./registration";
import { schema } from "@panel/db";
import { eq } from "drizzle-orm";

// Needs a real Postgres (TEST_DATABASE_URL). Skipped otherwise; CI always sets it.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("registration mode store (real database)", () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase();
  }, 60_000);
  afterAll(async () => {
    await t?.drop();
  });

  it("defaults to invite_only when nothing is stored", async () => {
    expect(await getRegistrationMode(t.db)).toBe("invite_only");
  });

  it("stores each mode, returns the previous one, and overwrites in place", async () => {
    expect(await setRegistrationMode(t.db, "open")).toBe("invite_only");
    expect(await getRegistrationMode(t.db)).toBe("open");
    expect(await setRegistrationMode(t.db, "closed")).toBe("open");
    expect(await getRegistrationMode(t.db)).toBe("closed");
    expect(await t.db.select().from(schema.systemState).where(eq(schema.systemState.key, "registration.mode"))).toHaveLength(1);
  });

  it("falls back to invite_only when the stored value is garbage", async () => {
    await t.db.update(schema.systemState).set({ value: { mode: "wide-open" } }).where(eq(schema.systemState.key, "registration.mode"));
    expect(await getRegistrationMode(t.db)).toBe("invite_only");
  });
});
