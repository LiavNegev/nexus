import { describe, expect, it } from "vitest";
import { createInviteMarker, googleLoginStatus, readCookie, verifyInviteMarker } from "./google-login";

const base = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret", PANEL_TRUSTED_ORIGINS: "https://box.tail1.ts.net:8443" };

describe("googleLoginStatus", () => {
  it("is off unless the flag is exactly true", () => {
    expect(googleLoginStatus(base)).toEqual({ enabled: false, reason: "flag_off" });
    expect(googleLoginStatus({ ...base, FEATURE_GOOGLE_LOGIN: "yes" })).toEqual({ enabled: false, reason: "flag_off" });
    expect(googleLoginStatus({ ...base, FEATURE_GOOGLE_LOGIN: "false" }).enabled).toBe(false);
  });
  it("needs the server client and an https address", () => {
    expect(googleLoginStatus({ ...base, FEATURE_GOOGLE_LOGIN: "true", GOOGLE_CLIENT_SECRET: "" })).toEqual({ enabled: false, reason: "no_client" });
    expect(googleLoginStatus({ ...base, FEATURE_GOOGLE_LOGIN: "true", PANEL_TRUSTED_ORIGINS: "http://lan:3080" })).toEqual({ enabled: false, reason: "no_https_origin" });
  });
  it("is on with all three, and returns to the https origin", () => {
    const status = googleLoginStatus({ ...base, FEATURE_GOOGLE_LOGIN: "TRUE", PANEL_URL: "http://192.0.2.1:3080" });
    expect(status).toMatchObject({ enabled: true, origin: "https://box.tail1.ts.net:8443", redirectUri: "https://box.tail1.ts.net:8443/api/auth/callback/google" });
  });
});

describe("invite marker", () => {
  const token = "t".repeat(43);
  const now = new Date("2026-01-01T00:00:00Z");
  it("round-trips", () => {
    expect(verifyInviteMarker(createInviteMarker(token, "s", now), "s", now)).toBe(token);
  });
  it("expires", () => {
    const marker = createInviteMarker(token, "s", now, 60);
    expect(verifyInviteMarker(marker, "s", new Date(now.getTime() + 59_000))).toBe(token);
    expect(verifyInviteMarker(marker, "s", new Date(now.getTime() + 61_000))).toBeNull();
  });
  it("rejects a wrong secret, a tampered expiry and garbage", () => {
    const marker = createInviteMarker(token, "s", now, 60);
    expect(verifyInviteMarker(marker, "other", now)).toBeNull();
    const [a, , c] = marker.split(".");
    expect(verifyInviteMarker(`${a}.9999999999.${c}`, "s", now)).toBeNull();
    expect(verifyInviteMarker("x.y", "s", now)).toBeNull();
    expect(verifyInviteMarker(null, "s", now)).toBeNull();
  });
});

describe("readCookie", () => {
  it("finds a cookie by exact name", () => {
    expect(readCookie("a=1; nexus_google_invite=abc.def; b=2", "nexus_google_invite")).toBe("abc.def");
    expect(readCookie("xnexus_google_invite=1", "nexus_google_invite")).toBeNull();
    expect(readCookie(null, "a")).toBeNull();
  });
});
