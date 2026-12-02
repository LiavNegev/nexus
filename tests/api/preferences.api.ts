import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE_URL, Client, connect, randomIp, seedUser, signIn } from "./helpers";

/** Per-user theme and language (ADR-013): saved on the account, rendered on <html> by the server. */
const db = connect();
let client: Client;

beforeAll(async () => {
  const user = await seedUser(db.db, "PrefUser");
  client = await signIn(user.email);
});

afterAll(async () => {
  await db.pool.end();
});

/** The opening <html ...> tag of a page. */
async function htmlTag(cookie: string, path = "/notifications"): Promise<string> {
  const response = await fetch(`${BASE_URL}${path}`, { redirect: "manual", headers: { "x-forwarded-for": randomIp(), ...(cookie ? { Cookie: cookie } : {}) } });
  expect(response.status).toBe(200);
  const tag = /<html\b[^>]*>/.exec(await response.text())?.[0];
  expect(tag).toBeDefined();
  return tag!;
}

describe("theme", () => {
  it("a saved dark theme is on <html> from the first byte", async () => {
    expect((await client.patch("/api/v1/me", { theme: "dark" })).status).toBe(200);
    const tag = await htmlTag(client.cookie);
    expect(tag).toContain('data-theme="dark"');
  });

  it("light is rendered too, and system leaves the choice to the browser script", async () => {
    await client.patch("/api/v1/me", { theme: "light" });
    expect(await htmlTag(client.cookie)).toContain('data-theme="light"');
    await client.patch("/api/v1/me", { theme: "system" });
    expect(await htmlTag(client.cookie)).not.toContain("data-theme=");
  });

  it("signed-out pages follow the system", async () => {
    expect(await htmlTag("", "/login")).not.toContain("data-theme=");
  });

  it("refuses a theme that does not exist", async () => {
    expect((await client.patch("/api/v1/me", { theme: "purple" })).status).toBe(400);
  });
});

describe("language", () => {
  it("English is lang=en dir=ltr, Hebrew lang=he dir=rtl", async () => {
    const saved = await client.patch("/api/v1/me", { locale: "en" });
    expect(saved.status).toBe(200);
    expect(await htmlTag(client.cookie)).toMatch(/lang="en" dir="ltr"/);
    await client.patch("/api/v1/me", { locale: "he" });
    expect(await htmlTag(client.cookie)).toMatch(/lang="he" dir="rtl"/);
  });

  it("the saved language beats a stale cookie", async () => {
    await client.patch("/api/v1/me", { locale: "en" });
    const tag = await htmlTag(`${client.cookie}; panel_locale=he`);
    expect(tag).toMatch(/lang="en" dir="ltr"/);
  });

  it("before sign-in the cookie decides", async () => {
    expect(await htmlTag("panel_locale=en", "/login")).toMatch(/lang="en" dir="ltr"/);
    expect(await htmlTag("", "/login")).toMatch(/lang="he" dir="rtl"/);
  });
});
