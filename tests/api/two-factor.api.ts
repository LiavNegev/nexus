import { createHmac, randomBytes } from "node:crypto";
import { schema } from "@panel/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeGoogle, type FakeGoogle } from "../../packages/core/src/testing/fake-google";
import { BASE_URL, PASSWORD, connect, randomIp, seedUser, signIn } from "./helpers";

/**
 * Two-step sign-in (ADR-018) over real HTTP: setup, sign-in with a code, backup codes, trusted
 * devices, replay and attempt limits, turning it off, the admin reset, and Google not skipping it.
 * Codes are computed here from the otpauth:// URI (RFC 6238), as an authenticator app would.
 */
const RUN = randomBytes(4).toString("hex");
const FAKE_PORT = 3202;
const db = connect();

// ------------------------------------------------------------------ TOTP like an authenticator app
function base32(text: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of text.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
/** The code for the 30-second step `offset` steps from now (the server accepts -1, 0, +1). */
function totp(uri: string, offset = 0): string {
  const url = new URL(uri);
  const key = base32(url.searchParams.get("secret")!);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const start = hmac[hmac.length - 1]! & 0x0f;
  return ((hmac.readUInt32BE(start) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

// ------------------------------------------------------------------ a browser with a cookie jar
class Browser {
  readonly ip = randomIp();
  private jar = new Map<string, string>();
  get cookie() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  has(suffix: string) {
    return [...this.jar.keys()].some((k) => k.endsWith(suffix));
  }
  forget(suffix: string) {
    for (const k of [...this.jar.keys()]) if (k.endsWith(suffix)) this.jar.delete(k);
  }
  adopt(headers: Headers) {
    for (const line of headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const at = pair!.indexOf("=");
      const name = pair!.slice(0, at).trim();
      const value = pair!.slice(at + 1).trim();
      const expired = !value || attrs.some((a) => /max-age=0\b/i.test(a.trim()));
      if (expired) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }
  async call(method: string, path: string, body?: unknown) {
    const response = await fetch(`${BASE_URL}${path}`, {
      method,
      redirect: "manual",
      headers: {
        Origin: BASE_URL,
        "x-forwarded-for": this.ip,
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.adopt(response.headers);
    const text = await response.text();
    let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: response.status, body: json, headers: response.headers };
  }
  signIn(email: string, password = PASSWORD) {
    return this.call("POST", "/api/auth/sign-in/email", { email, password });
  }
  async signedIn() {
    return (await this.call("GET", "/api/v1/me")).status === 200;
  }
}

const audit = async (userId: string, action: string) => (await db.db.select().from(schema.auditLog)).filter((r) => r.actorId === userId && r.action === action);
const userRow = async (id: string) => (await db.db.select().from(schema.user)).find((u) => u.id === id)!;

/** Turn two-step sign-in on for a freshly signed-in browser; returns the otpauth URI and backup codes. */
async function enable(browser: Browser) {
  const started = await browser.call("POST", "/api/auth/two-factor/enable", { password: PASSWORD });
  expect(started.status).toBe(200);
  const confirmed = await browser.call("POST", "/api/auth/two-factor/verify-totp", { code: totp(started.body.totpURI) });
  expect(confirmed.status).toBe(200);
  return { uri: started.body.totpURI as string, backupCodes: started.body.backupCodes as string[] };
}

describe("two-step sign-in", () => {
  let fake: FakeGoogle;
  beforeAll(async () => {
    fake = await startFakeGoogle(FAKE_PORT);
  });
  afterAll(async () => {
    await fake?.close();
    await db.pool.end();
  });

  describe("setup", () => {
    it("needs the password, and an unconfirmed setup changes nothing", async () => {
      const user = await seedUser(db.db, `Setup-${RUN}`);
      const browser = new Browser();
      await browser.signIn(user.email);
      expect((await browser.call("POST", "/api/auth/two-factor/enable", {})).status).toBe(400);
      expect((await browser.call("POST", "/api/auth/two-factor/enable", { password: "wrong-password-1" })).body.code).toBe("INVALID_PASSWORD");

      const started = await browser.call("POST", "/api/auth/two-factor/enable", { password: PASSWORD });
      expect(started.status).toBe(200);
      const uri = new URL(started.body.totpURI);
      expect(uri.protocol).toBe("otpauth:");
      expect(uri.searchParams.get("issuer")).toBe("Nexus");
      expect(started.body.backupCodes).toHaveLength(10);

      // Not on until a code is confirmed: password-only sign-in still works.
      expect((await userRow(user.id)).twoFactorEnabled).toBe(false);
      const other = new Browser();
      expect((await other.signIn(user.email)).body.twoFactorRedirect).toBeUndefined();
      expect(await other.signedIn()).toBe(true);
      // Stored encrypted: neither the secret nor a backup code appears in the row.
      const row = (await db.db.select().from(schema.twoFactor)).find((r) => r.userId === user.id)!;
      expect(row.secret).not.toContain(uri.searchParams.get("secret")!);
      expect(row.backupCodes).not.toContain(started.body.backupCodes[0]);
    });

    it("turns on after a correct code, keeps the browser signed in, and is audited", async () => {
      const user = await seedUser(db.db, `On-${RUN}`);
      const browser = new Browser();
      await browser.signIn(user.email);
      const started = await browser.call("POST", "/api/auth/two-factor/enable", { password: PASSWORD });
      expect((await browser.call("POST", "/api/auth/two-factor/verify-totp", { code: "000000" })).status).toBe(401);
      expect((await browser.call("POST", "/api/auth/two-factor/verify-totp", { code: totp(started.body.totpURI) })).status).toBe(200);
      expect((await userRow(user.id)).twoFactorEnabled).toBe(true);
      expect(await browser.signedIn()).toBe(true);
      expect(await audit(user.id, "auth.two_factor_enabled")).toHaveLength(1);
    });
  });

  describe("signing in", () => {
    let user: { id: string; email: string };
    let uri: string;
    let backupCodes: string[];
    beforeAll(async () => {
      user = await seedUser(db.db, `SignIn-${RUN}`);
      const browser = new Browser();
      await browser.signIn(user.email);
      ({ uri, backupCodes } = await enable(browser));
    });

    it("a correct password alone does not sign in; the right code does", async () => {
      const browser = new Browser();
      const first = await browser.signIn(user.email);
      expect(first.status).toBe(200);
      expect(first.body.twoFactorRedirect).toBe(true);
      expect(await browser.signedIn()).toBe(false);
      expect(browser.has(".two_factor")).toBe(true);
      expect(await audit(user.id, "auth.two_factor_challenge")).not.toHaveLength(0);

      expect((await browser.call("POST", "/api/auth/two-factor/verify-totp", { code: "000000" })).status).toBe(401);
      expect(await browser.signedIn()).toBe(false);
      // The next step's code: the current one was used to turn it on and may not be replayed.
      expect((await browser.call("POST", "/api/auth/two-factor/verify-totp", { code: totp(uri, 1) })).status).toBe(200);
      expect(await browser.signedIn()).toBe(true);
      const signIns = await audit(user.id, "auth.sign_in");
      expect(signIns.some((r) => (r.meta as { method?: string } | null)?.method === "password+totp")).toBe(true);
    });

    it("refuses a code that was already used (replay)", async () => {
      const browser = new Browser();
      await browser.signIn(user.email);
      // totp(uri, 1) was used in the previous test.
      const replay = await browser.call("POST", "/api/auth/two-factor/verify-totp", { code: totp(uri, 1) });
      expect(replay.status).toBe(401);
      expect(replay.body.code).toBe("INVALID_CODE");
      expect(await browser.signedIn()).toBe(false);
    });

    it("a code without a pending sign-in does nothing", async () => {
      const browser = new Browser();
      const response = await browser.call("POST", "/api/auth/two-factor/verify-totp", { code: totp(uri, -1) });
      expect(response.status).toBe(401);
      expect(await browser.signedIn()).toBe(false);
    });

    it("ends the pending sign-in after 5 wrong codes", async () => {
      const browser = new Browser();
      await browser.signIn(user.email);
      const statuses = [];
      for (let i = 0; i < 6; i++) {
        // Wrong codes from different addresses, so this checks the per-sign-in limit, not the per-address one.
        const response = await fetch(`${BASE_URL}/api/auth/two-factor/verify-totp`, {
          method: "POST",
          headers: { Origin: BASE_URL, Cookie: browser.cookie, "Content-Type": "application/json", "x-forwarded-for": randomIp() },
          body: JSON.stringify({ code: String(100000 + i) }),
        });
        statuses.push({ status: response.status, code: ((await response.json()) as { code?: string }).code });
      }
      expect(statuses.slice(0, 5).every((s) => s.status === 401)).toBe(true);
      expect(statuses[5]!.code).toBe("TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE");
      expect((await audit(user.id, "auth.two_factor_challenge")).length).toBeGreaterThan(0);
    });

    it("a backup code works once", async () => {
      const first = new Browser();
      await first.signIn(user.email);
      expect((await first.call("POST", "/api/auth/two-factor/verify-backup-code", { code: backupCodes[0] })).status).toBe(200);
      expect(await first.signedIn()).toBe(true);

      const second = new Browser();
      await second.signIn(user.email);
      expect((await second.call("POST", "/api/auth/two-factor/verify-backup-code", { code: backupCodes[0] })).status).toBe(401);
      expect(await second.signedIn()).toBe(false);
    });

    it("a trusted device skips the code for 30 days; others still need it", async () => {
      const browser = new Browser();
      await browser.signIn(user.email);
      expect((await browser.call("POST", "/api/auth/two-factor/verify-backup-code", { code: backupCodes[1], trustDevice: true })).status).toBe(200);
      expect(browser.has(".trust_device")).toBe(true);
      await browser.call("POST", "/api/auth/sign-out", {});
      browser.forget(".session_token");
      const again = await browser.signIn(user.email);
      expect(again.body.twoFactorRedirect).toBeUndefined();
      expect(await browser.signedIn()).toBe(true);

      const elsewhere = new Browser();
      expect((await elsewhere.signIn(user.email)).body.twoFactorRedirect).toBe(true);
    });

    it("a wrong password still fails before any code is asked", async () => {
      const browser = new Browser();
      const response = await browser.signIn(user.email, "wrong-password-1");
      expect(response.status).toBe(401);
      expect(browser.has(".two_factor")).toBe(false);
    });
  });

  describe("managing it", () => {
    it("new backup codes need the password and replace the old ones", async () => {
      const user = await seedUser(db.db, `Codes-${RUN}`);
      const browser = new Browser();
      await browser.signIn(user.email);
      const { backupCodes } = await enable(browser);
      expect((await browser.call("POST", "/api/auth/two-factor/generate-backup-codes", { password: "wrong-password-1" })).status).toBe(400);
      const fresh = await browser.call("POST", "/api/auth/two-factor/generate-backup-codes", { password: PASSWORD });
      expect(fresh.status).toBe(200);
      expect(await audit(user.id, "auth.backup_codes_regenerated")).toHaveLength(1);

      const old = new Browser();
      await old.signIn(user.email);
      expect((await old.call("POST", "/api/auth/two-factor/verify-backup-code", { code: backupCodes[2] })).status).toBe(401);
      expect((await old.call("POST", "/api/auth/two-factor/verify-backup-code", { code: fresh.body.backupCodes[0] })).status).toBe(200);
    });

    it("turning it off needs the password, then password-only sign-in works again", async () => {
      const user = await seedUser(db.db, `Off-${RUN}`);
      const browser = new Browser();
      await browser.signIn(user.email);
      await enable(browser);
      expect((await browser.call("POST", "/api/auth/two-factor/disable", { password: "wrong-password-1" })).status).toBe(400);
      expect((await browser.call("POST", "/api/auth/two-factor/disable", { password: PASSWORD })).status).toBe(200);
      expect(await browser.signedIn()).toBe(true);
      expect((await userRow(user.id)).twoFactorEnabled).toBe(false);
      expect(await audit(user.id, "auth.two_factor_disabled")).toHaveLength(1);
      const later = new Browser();
      expect((await later.signIn(user.email)).body.twoFactorRedirect).toBeUndefined();
      expect(await later.signedIn()).toBe(true);
    });
  });

  describe("admin reset", () => {
    it("is admin-only, needs the admin's password, signs the person out and is audited", async () => {
      const admin = await seedUser(db.db, `Admin2fa-${RUN}`, "admin");
      const member = await seedUser(db.db, `Lost-${RUN}`);
      const other = await seedUser(db.db, `Nosy-${RUN}`);
      const memberBrowser = new Browser();
      await memberBrowser.signIn(member.email);
      await enable(memberBrowser);
      expect(await memberBrowser.signedIn()).toBe(true);

      const path = `/api/v1/admin/users/${member.id}/two-factor`;
      expect((await (await signIn(other.email)).delete(path, { password: PASSWORD })).status).toBe(404);
      const adminClient = await signIn(admin.email);
      expect((await adminClient.delete(path, { password: "wrong-password-1" })).status).toBe(403);
      const listed = await adminClient.get("/api/v1/admin/users");
      expect(listed.body.users.find((u: { id: string }) => u.id === member.id).twoFactorEnabled).toBe(true);

      expect((await adminClient.delete(path, { password: PASSWORD })).status).toBe(204);
      expect(await memberBrowser.signedIn()).toBe(false);
      expect((await userRow(member.id)).twoFactorEnabled).toBe(false);
      const fresh = new Browser();
      expect((await fresh.signIn(member.email)).body.twoFactorRedirect).toBeUndefined();
      const lines = await audit(admin.id, "user.two_factor_reset");
      expect(lines.map((l) => l.target)).toContain(`user:${member.id}`);
      expect((await adminClient.delete(`/api/v1/admin/users/no-such-user/two-factor`, { password: PASSWORD })).status).toBe(404);
    });
  });

  describe("Sign in with Google", () => {
    it("does not skip the code: it ends on the code page, and the code finishes the sign-in", async () => {
      // An existing member with two-step sign-in on. Google links to them on first use
      // (verified e-mail, same address), then must still ask for the code.
      const member = await seedUser(db.db, `G2fa-${RUN}`);
      const email = member.email;
      const browser = new Browser();
      await browser.signIn(email);
      const { uri } = await enable(browser);

      fake.identity = { sub: `g2fa-sub-${RUN}`, email, email_verified: true, name: "G Person" };
      const google = new Browser();
      const start = await fetch(`${BASE_URL}/api/auth/sign-in/social`, {
        method: "POST",
        headers: { Origin: BASE_URL, "x-forwarded-for": google.ip, "x-forwarded-proto": "https", "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "google", callbackURL: "/shared", errorCallbackURL: "/login" }),
      });
      expect(start.status).toBe(200);
      google.adopt(start.headers);
      const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state");
      const back = await google.call("GET", `/api/auth/callback/google?code=good-code&state=${state}`);
      expect(back.status).toBe(302);
      expect(back.headers.get("location")).toBe("/login/two-factor?next=%2Fshared");
      expect(await google.signedIn()).toBe(false);
      expect(google.has(".two_factor")).toBe(true);
      expect((await audit(member.id, "auth.two_factor_challenge")).some((r) => (r.meta as { method?: string } | null)?.method === "google")).toBe(true);

      expect((await google.call("POST", "/api/auth/two-factor/verify-totp", { code: totp(uri, 1) })).status).toBe(200);
      expect(await google.signedIn()).toBe(true);
    });
  });
});
