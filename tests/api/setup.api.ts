import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE_URL, Client, connect, cookieFrom } from "./helpers";

/** First-time setup: the first account is the admin, then sign-up closes (ADR-004). */
const db = connect();

const signUp = (email: string) =>
  fetch(`${BASE_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE_URL, "x-forwarded-for": "198.51.100.200" },
    body: JSON.stringify({ name: "First", email, password: "long-enough-password" }),
  });

beforeAll(async () => {
  // Other files seed their own users; this one needs an empty system.
  await db.pool.query(`delete from "user"`);
});

afterAll(async () => {
  await db.pool.query(`delete from "user"`);
  await db.pool.end();
});

describe("first-time setup", () => {
  it("the first user becomes admin and owns an instance of every shareable module", async () => {
    const response = await signUp("first@example.test");
    expect(response.status).toBe(200);
    const me = await new Client(cookieFrom(response.headers)).get("/api/v1/me");
    expect(me.body.user.role).toBe("admin");
    expect(((await new Client(cookieFrom(response.headers)).get("/api/v1/instances")).body.own as unknown[]).length).toBe(7);
  });

  it("any later sign-up is refused", async () => {
    expect((await signUp("second@example.test")).status).toBeGreaterThanOrEqual(400);
    expect((await db.pool.query(`select 1 from "user"`)).rowCount).toBe(1);
  });
});
