import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyEmailChange, cancelEmailChange, createEmailChange, EMAIL_CHANGE_TTL_MS, hashEmailToken, setEmailDirectly } from "./email-change";

// Needs a real Postgres (TEST_DATABASE_URL). Skipped otherwise; CI always sets it.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("e-mail change tokens (real database)", () => {
  let t: TestDatabase;
  const email = async (id: string) => (await t.db.select({ email: schema.user.email, verified: schema.user.emailVerified }).from(schema.user).where(eq(schema.user.id, id)))[0];

  beforeAll(async () => {
    t = await createTestDatabase();
    for (const id of ["ec-a", "ec-b"]) await t.db.insert(schema.user).values({ id, name: id, email: `${id}@example.test` });
  }, 60_000);
  afterAll(async () => {
    await t?.drop();
  });

  it("stores only the SHA-256 of the token, never the token", async () => {
    const { token } = await createEmailChange(t.db, { userId: "ec-a", email: "New1@Example.test" });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await t.db.select().from(schema.verification).where(eq(schema.verification.identifier, "email-change:ec-a"));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.value).toBe(`${hashEmailToken(token)}|new1@example.test`);
    expect(rows[0]!.value).not.toContain(token);
  });

  it("applies once: the second use of the same token is invalid, and the e-mail is verified", async () => {
    const { token } = await createEmailChange(t.db, { userId: "ec-a", email: "applied@example.test" });
    const result = await applyEmailChange(t.db, token);
    expect(result).toMatchObject({ ok: true, userId: "ec-a", email: "applied@example.test", previousEmail: "ec-a@example.test" });
    expect(await email("ec-a")).toEqual({ email: "applied@example.test", verified: true });
    expect(await applyEmailChange(t.db, token)).toEqual({ ok: false, error: "invalid" });
  });

  it("a new request replaces the old one: the old link stops working", async () => {
    const first = await createEmailChange(t.db, { userId: "ec-b", email: "first@example.test" });
    const second = await createEmailChange(t.db, { userId: "ec-b", email: "second@example.test" });
    expect(await t.db.select().from(schema.verification).where(eq(schema.verification.identifier, "email-change:ec-b"))).toHaveLength(1);
    expect(await applyEmailChange(t.db, first.token)).toEqual({ ok: false, error: "invalid" });
    expect(await applyEmailChange(t.db, second.token)).toMatchObject({ ok: true, email: "second@example.test" });
  });

  it("refuses an expired token and a made-up one", async () => {
    const past = new Date(Date.now() - EMAIL_CHANGE_TTL_MS - 60_000);
    const { token } = await createEmailChange(t.db, { userId: "ec-a", email: "late@example.test", now: past });
    expect(await applyEmailChange(t.db, token)).toEqual({ ok: false, error: "invalid" });
    expect(await applyEmailChange(t.db, "x".repeat(43))).toEqual({ ok: false, error: "invalid" });
    expect((await email("ec-a"))!.email).toBe("applied@example.test");
  });

  it("does not apply when the address was taken in the meantime", async () => {
    const { token } = await createEmailChange(t.db, { userId: "ec-a", email: "Second@example.test" });
    expect(await applyEmailChange(t.db, token)).toEqual({ ok: false, error: "email_taken" });
    expect((await email("ec-a"))!.email).toBe("applied@example.test");
  });

  it("cancel removes the pending change; setEmailDirectly detects a taken address", async () => {
    const { token } = await createEmailChange(t.db, { userId: "ec-a", email: "cancelled@example.test" });
    await cancelEmailChange(t.db, "ec-a");
    expect(await applyEmailChange(t.db, token)).toEqual({ ok: false, error: "invalid" });
    expect(await setEmailDirectly(t.db, "ec-a", "SECOND@example.test")).toEqual({ ok: false, error: "email_taken" });
    expect(await setEmailDirectly(t.db, "ec-a", "Direct@Example.test")).toEqual({ ok: true, previousEmail: "applied@example.test" });
    expect(await email("ec-a")).toEqual({ email: "direct@example.test", verified: false });
  });
});
