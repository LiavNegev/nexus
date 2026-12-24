import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Starts the real web app (`next start`) against a throwaway database and stops it again.
 * Needs a Postgres where the user may CREATE DATABASE (default: the local test container).
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const web = path.join(root, "apps/web");
export const PORT = 3201;
export const BASE_URL = `http://127.0.0.1:${PORT}`;
/** tasks.api.ts runs a fake Google here; the web app under test is pointed at it. */
export const FAKE_GOOGLE_PORT = 3202;
/** server-logs.api.ts runs a fake Docker API here; the web app under test reads container logs from it. */
export const FAKE_DOCKER_PORT = 3203;

process.env.TEST_DATABASE_URL ??= "postgres://postgres:test@127.0.0.1:5434/nexus_test";

/** The newest modification time under the folders the build depends on. */
function newestSource(dirs: string[]): number {
  let newest = 0;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else newest = Math.max(newest, statSync(full).mtimeMs);
    }
  };
  dirs.forEach(walk);
  return newest;
}

function ensureBuild() {
  const marker = path.join(web, ".next/BUILD_ID");
  const sources = [path.join(web, "src"), path.join(root, "packages/core/src"), path.join(root, "packages/core/messages"), path.join(root, "packages/db/src")];
  if (existsSync(marker) && statSync(marker).mtimeMs > newestSource(sources)) return;
  console.log("[api-tests] building the web app (first run or sources changed)...");
  execFileSync("pnpm", ["--filter", "web", "build"], { cwd: root, stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } });
}

async function waitForHealth(server: ChildProcess) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`next start exited with code ${server.exitCode}`);
    try {
      const response = await fetch(`${BASE_URL}/api/v1/health`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("the web app did not become healthy in time");
}

export default async function setup() {
  const { createTestDatabase } = await import("@panel/db/testing");
  const database = await createTestDatabase();
  ensureBuild();
  // Empty at first: mobile-app.api.ts publishes a release into it while the server runs.
  const releasesDir = mkdtempSync(path.join(os.tmpdir(), "nexus-api-releases-"));

  // Vitest sets TEST/VITEST*; libraries (better-auth) relax security checks when they see them, so
  // the server under test must not inherit them: it has to behave exactly like production.
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "TEST" && !key.startsWith("VITEST")));
  // Throwaway secrets: they exist only for this run.
  const env = {
    ...inherited,
    NODE_ENV: "production",
    PORT: String(PORT),
    DATABASE_URL: database.url,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    BETTER_AUTH_URL: BASE_URL,
    PANEL_URL: BASE_URL,
    APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    NEXT_TELEMETRY_DISABLED: "1",
    // Same as the Docker image: the preload records the TCP peer; the test client (127.0.0.1) plays the
    // trusted proxy, so the tests can choose their "client address" with X-Forwarded-For or CF-Connecting-IP.
    NODE_OPTIONS: `--require ${path.join(web, "peer-guard.cjs")}`,
    TRUSTED_PROXY_IPS: "127.0.0.1",
    // Google, faked: never the real one. The https address is what the server-level OAuth client returns to.
    GOOGLE_API_BASE_URL: `http://127.0.0.1:${FAKE_GOOGLE_PORT}`,
    GOOGLE_OAUTH_TOKEN_URL: `http://127.0.0.1:${FAKE_GOOGLE_PORT}/token`,
    GOOGLE_OAUTH_REVOKE_URL: `http://127.0.0.1:${FAKE_GOOGLE_PORT}/revoke`,
    GOOGLE_CLIENT_ID: "server-client-id-for-tests",
    GOOGLE_CLIENT_SECRET: "server-client-secret-for-tests",
    PANEL_TRUSTED_ORIGINS: "https://panel.test.ts.net:8443",
    // Sign in with Google is on for the main test server (google-login.api.ts starts its own with it off).
    FEATURE_GOOGLE_LOGIN: "true",
    MOBILE_RELEASES_DIR: releasesDir,
    // server-host.api.ts listens here as a fake host service; otherwise nothing does.
    NEXUS_HOST_SOCKET: path.join(releasesDir, "nexus-host.sock"),
    DOCKER_API_URL: `http://127.0.0.1:${FAKE_DOCKER_PORT}`,
  };
  const server = spawn(path.join(web, "node_modules/.bin/next"), ["start", "-p", String(PORT), "-H", "127.0.0.1"], { cwd: web, env, stdio: ["ignore", "pipe", "pipe"] });
  const log: string[] = [];
  server.stdout?.on("data", (chunk: Buffer) => log.push(chunk.toString()));
  server.stderr?.on("data", (chunk: Buffer) => log.push(chunk.toString()));
  try {
    await waitForHealth(server);
  } catch (error) {
    server.kill("SIGTERM");
    await database.drop();
    console.error(log.join(""));
    throw error;
  }

  // The test files read these; process.env set here is inherited by the test workers.
  process.env.API_TEST_DATABASE_URL = database.url;
  process.env.API_TEST_BASE_URL = BASE_URL;
  process.env.API_TEST_RELEASES_DIR = releasesDir;
  process.env.API_TEST_HOST_SOCKET = env.NEXUS_HOST_SOCKET;

  return async () => {
    server.kill("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await database.drop();
    rmSync(releasesDir, { recursive: true, force: true });
  };
}
