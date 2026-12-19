import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseLatest, publicRelease, readLatestRelease } from "./mobile-release";

const good = { versionCode: 7, versionName: "1.2.0", sha256: "a".repeat(64), size: 5, publishedAt: "2026-12-19T10:00:00Z", notes: "Fixes", file: "nexus-1.2.0.apk" };
let dir: string;
const env = () => ({ MOBILE_RELEASES_DIR: dir }) as NodeJS.ProcessEnv;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "nexus-rel-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("parseLatest", () => {
  it("accepts a complete entry", () => expect(parseLatest(good)).toMatchObject({ versionCode: 7, file: "nexus-1.2.0.apk" }));
  it.each([
    { file: "../x.apk" },
    { file: "a/b.apk" },
    { file: "/etc/passwd" },
    { file: ".hidden" },
    { versionCode: 0 },
    { sha256: "xyz" },
    { size: 0 },
    { publishedAt: "yesterday" },
    { versionName: "" },
  ])("rejects %j", (bad) => expect(parseLatest({ ...good, ...bad })).toBeNull());
  it("turns missing notes into null", () => expect(parseLatest({ ...good, notes: undefined })?.notes).toBeNull());
});

describe("readLatestRelease", () => {
  it("is null when nothing is published", async () => expect(await readLatestRelease(env())).toBeNull());
  it("reads a consistent folder and hides the file name", async () => {
    await writeFile(path.join(dir, "latest.json"), JSON.stringify(good));
    await writeFile(path.join(dir, good.file), "12345");
    const release = await readLatestRelease(env());
    expect(release?.path).toBe(path.join(dir, good.file));
    expect(publicRelease(release!)).not.toHaveProperty("file");
  });
  it("is null when the size does not match, the APK is missing or the JSON is broken", async () => {
    await writeFile(path.join(dir, "latest.json"), JSON.stringify(good));
    expect(await readLatestRelease(env())).toBeNull(); // no apk
    await writeFile(path.join(dir, good.file), "123");
    expect(await readLatestRelease(env())).toBeNull(); // size 3 != 5
    await writeFile(path.join(dir, "latest.json"), "{nope");
    expect(await readLatestRelease(env())).toBeNull();
  });
});
