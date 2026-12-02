import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * auth.ts needs a database to run, so these guard the security-relevant settings by reading it
 * (same approach as route-guard.test.ts). Behaviour is covered over HTTP in tests/api.
 */
const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "auth.ts"), "utf8");

describe("better-auth security settings", () => {
  it("encrypts stored OAuth tokens (access/refresh by better-auth, id token by our hook)", () => {
    expect(source).toMatch(/encryptOAuthTokens:\s*true/);
    expect(source).toContain("protectIdToken(account.idToken)");
  });
  it("requires 10-character passwords, rate limits everywhere, and enables bearer auth", () => {
    expect(source).toMatch(/minPasswordLength:\s*10/);
    expect(source).toMatch(/rateLimit:\s*\{\s*enabled:\s*true/);
    expect(source).toContain("bearer()");
  });
  it("keeps 30-day sessions refreshed daily", () => {
    expect(source).toMatch(/expiresIn:\s*60 \* 60 \* 24 \* 30,\s*updateAge:\s*60 \* 60 \* 24/);
  });
});
