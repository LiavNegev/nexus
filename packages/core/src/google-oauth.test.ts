import { describe, expect, it } from "vitest";
import { httpsOrigin, serverClientInfo, serverRedirectUri } from "./google-oauth";

describe("httpsOrigin", () => {
  it("takes PANEL_URL when it is https", () => {
    expect(httpsOrigin({ PANEL_URL: "https://box.tail1234.ts.net:8443/some/path" })).toBe("https://box.tail1234.ts.net:8443");
  });

  it("skips plain-http addresses and finds the first https trusted origin", () => {
    expect(
      httpsOrigin({
        BETTER_AUTH_URL: "http://192.0.2.10:3080",
        PANEL_TRUSTED_ORIGINS: "http://other.lan, ,not a url,https://box.tail1234.ts.net:8443,https://second.example",
      }),
    ).toBe("https://box.tail1234.ts.net:8443");
  });

  it("prefers BETTER_AUTH_URL (what compose passes) over PANEL_URL, and returns null without https", () => {
    expect(httpsOrigin({ BETTER_AUTH_URL: "https://a.example", PANEL_URL: "https://b.example" })).toBe("https://a.example");
    expect(httpsOrigin({ PANEL_URL: "http://192.0.2.10:3080", PANEL_TRUSTED_ORIGINS: "http://x.lan" })).toBeNull();
    expect(httpsOrigin({})).toBeNull();
  });
});

describe("server client", () => {
  it("builds the redirect URI from the https origin", () => {
    expect(serverRedirectUri({ PANEL_TRUSTED_ORIGINS: "https://box.ts.net:8443" })).toBe("https://box.ts.net:8443/api/v1/calendar/oauth/callback");
  });

  it("is configured only with both id and secret", () => {
    expect(serverClientInfo({ GOOGLE_CLIENT_ID: "id", PANEL_URL: "https://x.example" })).toEqual({ configured: false, redirectUri: "https://x.example/api/v1/calendar/oauth/callback" });
    expect(serverClientInfo({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" })).toEqual({ configured: true, redirectUri: null });
  });
});
