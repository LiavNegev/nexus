import { describe, expect, it } from "vitest";
import { validateHaUrl } from "./client";

describe("validateHaUrl", () => {
  it("accepts http(s) origins, including private LAN addresses", () => {
    expect(validateHaUrl("http://192.168.1.10:8123")).toEqual({ ok: true, url: "http://192.168.1.10:8123" });
    expect(validateHaUrl("https://ha.local/")).toEqual({ ok: true, url: "https://ha.local" });
    expect(validateHaUrl("  http://homeassistant.local:8123 ")).toEqual({ ok: true, url: "http://homeassistant.local:8123" });
  });
  it("rejects other protocols, credentials, paths, queries and fragments", () => {
    expect(validateHaUrl("ftp://x")).toMatchObject({ ok: false, reason: "protocol" });
    expect(validateHaUrl("ws://x:8123")).toMatchObject({ ok: false, reason: "protocol" });
    expect(validateHaUrl("http://user:pw@x:8123")).toMatchObject({ ok: false, reason: "credentials" });
    expect(validateHaUrl("http://u@x")).toMatchObject({ ok: false, reason: "credentials" });
    expect(validateHaUrl("http://x:8123/api")).toMatchObject({ ok: false, reason: "path" });
    expect(validateHaUrl("http://x:8123/?a=1")).toMatchObject({ ok: false, reason: "path" });
    expect(validateHaUrl("http://x:8123/#f")).toMatchObject({ ok: false, reason: "path" });
    expect(validateHaUrl("not a url")).toMatchObject({ ok: false, reason: "invalid" });
    expect(validateHaUrl("")).toMatchObject({ ok: false, reason: "invalid" });
  });
});
