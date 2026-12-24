import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Every API route must go through an authorization wrapper, so that a new route cannot be
 * added without an access decision (ADR-003). Add new routes to the code, not to the
 * allow-list: the allow-list is only for endpoints that are public by contract.
 */
const API_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "app", "api", "v1");

const PUBLIC_BY_CONTRACT = new Set([
  "health", // liveness probe, exposes up/down only
  "calendar/oauth/callback", // Google redirects here; does its own session + state-cookie checks
  "invites/[token]", // the invite token is the credential
  "invites/[token]/accept",
  "me/email/verify", // the single-use e-mail link token is the credential
  "registration", // public: only tells the sign-in page whether to show "Create account"
  "register", // public: works only while the admin set registration to open; rate limited
  "auth/mobile/token", // the one-time code + PKCE verifier are the credentials; rate-limited
  "auth/mobile/login", // e-mail + password are the credentials (ADR-025); rate-limited per address and per e-mail
  "auth/mobile/login/two-factor", // the challenge + a code are the credentials; 5 tries per challenge
  "mobile/app", // the newest app release: public metadata only
  "mobile/app/apk", // the signed APK file; the app checks its sha256
]);

const GUARDS = /\b(withModule|withAdmin|withServerAdmin|withUser)\s*\(/;

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === "route.ts" ? [full] : [];
  });
}

const routes = routeFiles(API_ROOT).map((file) => path.relative(API_ROOT, path.dirname(file)).split(path.sep).join("/"));

describe("API route guard inventory", () => {
  it("finds the routes", () => {
    expect(routes.length).toBeGreaterThan(30);
  });

  it("every route uses withModule, withAdmin or withUser unless public by contract", () => {
    const unguarded = routes.filter((route) => {
      if (PUBLIC_BY_CONTRACT.has(route)) return false;
      return !GUARDS.test(readFileSync(path.join(API_ROOT, route, "route.ts"), "utf8"));
    });
    expect(unguarded).toEqual([]);
  });

  it("every handler under /server answers members with 403 (withServerAdmin, ADR-028)", () => {
    const server = routes.filter((route) => route === "server" || route.startsWith("server/"));
    expect(server.length).toBeGreaterThan(10);
    for (const route of server) {
      const handlers = readFileSync(path.join(API_ROOT, route, "route.ts"), "utf8").split(/^export (?:async )?function /m).slice(1);
      expect(handlers.length, route).toBeGreaterThan(0);
      for (const handler of handlers) expect(handler, route).toMatch(/return withServerAdmin\(/);
    }
  });

  it("the public routes are exactly the documented ones (docs/deploy/cloudflare.md, ADR-023)", () => {
    // /api/v1/* is reachable from the internet through the Cloudflare Access bypass: adding a public
    // route is a security decision, so it must be added here AND to the docs deliberately.
    expect([...PUBLIC_BY_CONTRACT].sort()).toEqual(
      ["auth/mobile/login", "auth/mobile/login/two-factor", "auth/mobile/token", "calendar/oauth/callback", "health", "invites/[token]", "invites/[token]/accept", "me/email/verify", "mobile/app", "mobile/app/apk", "register", "registration"].sort(),
    );
  });

  it("public routes that take a secret or create things are rate limited per client", () => {
    const needsLimit = ["auth/mobile/login", "auth/mobile/login/two-factor", "auth/mobile/token", "invites/[token]", "invites/[token]/accept", "me/email/verify", "register"];
    for (const route of needsLimit) expect(readFileSync(path.join(API_ROOT, route, "route.ts"), "utf8")).toMatch(/rateLimited\(/);
  });

  it("the allow-list only names routes that exist", () => {
    for (const route of PUBLIC_BY_CONTRACT) expect(routes).toContain(route);
  });

  it("every exported handler of a guarded route is wrapped", () => {
    // A file with GET guarded but POST left open would pass the check above.
    const open: string[] = [];
    for (const route of routes) {
      if (PUBLIC_BY_CONTRACT.has(route)) continue;
      const source = readFileSync(path.join(API_ROOT, route, "route.ts"), "utf8");
      const handlers = source.split(/^export (?:async )?function /m).slice(1);
      for (const handler of handlers) if (!GUARDS.test(handler)) open.push(`${route}: ${handler.split("(")[0]}`);
    }
    expect(open).toEqual([]);
  });
});
