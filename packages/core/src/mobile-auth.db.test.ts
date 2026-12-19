import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { consumeLoginChallenge, createLoginChallenge, failLoginAttempt, takeLoginAttempt, verifyTotp } from "./mobile-auth";

const suite = testDatabaseUrl ? describe : describe.skip;

suite("mobile sign-in challenges (real database)", () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase();
    await t.db.insert(schema.user).values({ id: "ch-user", name: "c", email: "ch@example.test" });
  }, 60_000);
  afterAll(async () => {
    await t?.drop();
  });

  it("is single use", async () => {
    const challenge = await createLoginChallenge(t.db, "ch-user");
    const attempt = await takeLoginAttempt(t.db, challenge);
    expect(attempt?.userId).toBe("ch-user");
    expect(await consumeLoginChallenge(t.db, attempt!)).toBe(true);
    expect(await consumeLoginChallenge(t.db, attempt!)).toBe(false);
    expect(await takeLoginAttempt(t.db, challenge)).toBeNull();
  });

  it("stores only a hash and refuses unknown ones", async () => {
    const challenge = await createLoginChallenge(t.db, "ch-user");
    const rows = await t.db.select().from(schema.mobileLoginChallenges);
    expect(rows.some((r) => r.challengeHash === challenge)).toBe(false);
    expect(await takeLoginAttempt(t.db, "x".repeat(43))).toBeNull();
  });

  it("expires after 5 minutes", async () => {
    const challenge = await createLoginChallenge(t.db, "ch-user");
    expect(await takeLoginAttempt(t.db, challenge, new Date(Date.now() + 5 * 60_000 + 1000))).toBeNull();
  });

  it("burns the challenge after the 5th wrong attempt", async () => {
    const challenge = await createLoginChallenge(t.db, "ch-user");
    for (let i = 1; i <= 5; i++) {
      const attempt = await takeLoginAttempt(t.db, challenge);
      expect(attempt?.attempt).toBe(i);
      await failLoginAttempt(t.db, attempt!);
    }
    expect(await takeLoginAttempt(t.db, challenge)).toBeNull();
  });
});

describe("verifyTotp", () => {
  const secret = "JBSWY3DPEHPK3PXP";
  const code = (at: number) => {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
    const h = createHmac("sha1", Buffer.from(secret)).update(counter).digest();
    const o = h[h.length - 1]! & 15;
    return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  };
  const now = 1_800_000_000_000;
  it("accepts the current and neighbouring steps, refuses others", () => {
    expect(verifyTotp(secret, code(now), now)).toBe(true);
    expect(verifyTotp(secret, code(now - 30_000), now)).toBe(true);
    expect(verifyTotp(secret, code(now + 30_000), now)).toBe(true);
    expect(verifyTotp(secret, code(now + 120_000), now)).toBe(false);
    expect(verifyTotp(secret, "12345", now)).toBe(false);
    expect(verifyTotp(secret, "abcdef", now)).toBe(false);
  });
});
