import { describe, expect, it } from "vitest";
import { shouldRetry } from "./calendar-store";

describe("shouldRetry", () => {
  const now = new Date("2026-11-23T10:17:00Z");
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

  it("always syncs connected accounts and never ones that need the user", () => {
    expect(shouldRetry({ status: "connected", lastSyncAt: null, createdAt: ago(1) }, now)).toBe(true);
    expect(shouldRetry({ status: "needs_auth", lastSyncAt: ago(1), createdAt: ago(1) }, now)).toBe(false);
  });

  it("retries a failed account every run for an hour, then hourly", () => {
    expect(shouldRetry({ status: "error", lastSyncAt: ago(20), createdAt: ago(9999) }, now)).toBe(true);
    expect(shouldRetry({ status: "error", lastSyncAt: ago(600), createdAt: ago(9999) }, now)).toBe(false);
    expect(shouldRetry({ status: "error", lastSyncAt: ago(600), createdAt: ago(9999) }, new Date("2026-11-23T11:02:00Z"))).toBe(true);
    // The first import failed a few minutes after connecting: keep trying every run.
    expect(shouldRetry({ status: "error", lastSyncAt: null, createdAt: ago(10) }, now)).toBe(true);
  });
});
