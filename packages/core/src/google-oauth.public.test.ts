import { describe, expect, it } from "vitest";
import { serverRedirectUri } from "./google-oauth";

describe("Google redirect URI behind a tunnel (ADR-023)", () => {
  it("uses the https public address even when LAN http origins are also trusted", () => {
    const env = { BETTER_AUTH_URL: "https://nexus.example.com", PANEL_TRUSTED_ORIGINS: "http://192.0.2.10:3080" };
    expect(serverRedirectUri(env)).toBe("https://nexus.example.com/api/v1/calendar/oauth/callback");
  });
  it("still finds a https extra while the main address is plain http (before cutover)", () => {
    const env = { BETTER_AUTH_URL: "http://192.0.2.10:3080", PANEL_TRUSTED_ORIGINS: "https://nexus.tailnet.ts.net" };
    expect(serverRedirectUri(env)).toBe("https://nexus.tailnet.ts.net/api/v1/calendar/oauth/callback");
  });
});
