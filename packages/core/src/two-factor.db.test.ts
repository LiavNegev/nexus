import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimTotpCode } from "./two-factor";
import { listUsers, resetTwoFactor } from "./users";

// Needs a real Postgres (TEST_DATABASE_URL). Skipped otherwise; CI always sets it.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("two-step sign-in storage (real database)", () => {
  let t: TestDatabase;
  const alice = "tf-alice";
  const bob = "tf-bob";

  beforeAll(async () => {
    t = await createTestDatabase();
    for (const id of [alice, bob]) await t.db.insert(schema.user).values({ id, name: id, email: `${id}@example.test` });
  }, 60_000);
  afterAll(async () => {
    await t?.drop();
  });

  describe("claimTotpCode", () => {
    it("accepts a code once per person, then refuses the replay", async () => {
      expect(await claimTotpCode(t.db, alice, "123456")).toBe(true);
      expect(await claimTotpCode(t.db, alice, "123456")).toBe(false);
      expect(await claimTotpCode(t.db, alice, "123 456")).toBe(false); // same code, typed with a space
      expect(await claimTotpCode(t.db, bob, "123456")).toBe(true); // other people are independent
    });

    it("lets two racing requests with the same code through only once", async () => {
      const results = await Promise.all(Array.from({ length: 8 }, () => claimTotpCode(t.db, alice, "654321")));
      expect(results.filter(Boolean)).toHaveLength(1);
    });

    it("forgets a code after two minutes and sweeps old rows", async () => {
      const start = new Date("2026-12-03T10:00:00Z");
      expect(await claimTotpCode(t.db, bob, "111111", start)).toBe(true);
      expect(await claimTotpCode(t.db, bob, "111111", new Date(start.getTime() + 60_000))).toBe(false);
      expect(await claimTotpCode(t.db, bob, "111111", new Date(start.getTime() + 121_000))).toBe(true);
      const left = await t.db.select().from(schema.totpUsedCode).where(eq(schema.totpUsedCode.code, "111111"));
      expect(left).toHaveLength(1);
    });
  });

  describe("resetTwoFactor (admin)", () => {
    it("turns it off, removes the secret, trusted devices and sessions, and leaves others alone", async () => {
      const far = new Date(Date.now() + 86_400_000);
      for (const id of [alice, bob]) {
        await t.db.update(schema.user).set({ twoFactorEnabled: true }).where(eq(schema.user.id, id));
        await t.db.insert(schema.twoFactor).values({ id: `tf-${id}`, userId: id, secret: "encrypted", backupCodes: "encrypted" });
        await t.db.insert(schema.session).values({ id: `s-${id}`, token: `token-${id}`, userId: id, expiresAt: far });
        await t.db.insert(schema.verification).values({ id: `v-${id}`, identifier: `trust-device-${id}`, value: id, expiresAt: far });
      }
      await t.db.insert(schema.verification).values({ id: "v-other", identifier: "2fa-pending", value: alice, expiresAt: far });

      expect(await resetTwoFactor(t.db, alice)).toEqual({ ok: true, wasEnabled: true });

      const users = await listUsers(t.db);
      expect(users.find((u) => u.id === alice)?.twoFactorEnabled).toBe(false);
      expect(users.find((u) => u.id === bob)?.twoFactorEnabled).toBe(true);
      expect(await t.db.select().from(schema.twoFactor).where(eq(schema.twoFactor.userId, alice))).toHaveLength(0);
      expect(await t.db.select().from(schema.session).where(eq(schema.session.userId, alice))).toHaveLength(0);
      const verifications = (await t.db.select().from(schema.verification)).map((v) => v.identifier).sort();
      // Only Alice's trusted-device record goes; other verification rows are not the reset's business.
      expect(verifications).toEqual(["2fa-pending", `trust-device-${bob}`]);
      expect(await t.db.select().from(schema.session).where(eq(schema.session.userId, bob))).toHaveLength(1);
    });

    it("reports an unknown user, and a user who never had it on", async () => {
      expect(await resetTwoFactor(t.db, "nobody")).toEqual({ ok: false, error: "not_found" });
      expect(await resetTwoFactor(t.db, alice)).toEqual({ ok: true, wasEnabled: false });
    });
  });
});
