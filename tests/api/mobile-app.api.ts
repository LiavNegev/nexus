import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BASE_URL, randomIp } from "./helpers";

/** The self-hosted update feed (ADR-025): public, 404 until a release is published. */
const dir = process.env.API_TEST_RELEASES_DIR!;
const get = (p: string) => fetch(`${BASE_URL}${p}`, { headers: { "x-forwarded-for": randomIp() } });

describe("mobile app release", () => {
  it("answers 404 not_found while nothing is published", async () => {
    for (const p of ["/api/v1/mobile/app", "/api/v1/mobile/app/apk"]) {
      const response = await get(p);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
    }
  });

  it("serves a published release without signing in", async () => {
    const apk = Buffer.from("not really an apk, but bytes are bytes");
    writeFileSync(path.join(dir, "nexus-1.0.0.apk"), apk);
    writeFileSync(path.join(dir, "latest.json"), JSON.stringify({ versionCode: 3, versionName: "1.0.0", sha256: createHash("sha256").update(apk).digest("hex"), size: apk.length, publishedAt: "2026-12-19T10:00:00.000Z", notes: "First", file: "nexus-1.0.0.apk" }));

    const info = await get("/api/v1/mobile/app");
    expect(info.status).toBe(200);
    expect(info.headers.get("cache-control")).toBe("no-store");
    const body = await info.json();
    expect(body).toMatchObject({ versionCode: 3, versionName: "1.0.0", size: apk.length, notes: "First" });
    expect(body.file).toBeUndefined();

    const file = await get("/api/v1/mobile/app/apk");
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    // Content-Length is set by the route, but Next streams the body chunked; size is checked via the bytes below.
    expect(file.headers.get("content-disposition")).toBe('attachment; filename="nexus.apk"');
    expect(file.headers.get("cache-control")).toContain("no-store");
    const bytes = Buffer.from(await file.arrayBuffer());
    expect(bytes.length).toBe(apk.length);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(body.sha256);
  });

  it("offers nothing when latest.json points outside the folder", async () => {
    writeFileSync(path.join(dir, "latest.json"), JSON.stringify({ versionCode: 4, versionName: "x", sha256: "a".repeat(64), size: 5, publishedAt: "2026-12-19T10:00:00.000Z", file: "../etc/passwd" }));
    expect((await get("/api/v1/mobile/app")).status).toBe(404);
  });
});
