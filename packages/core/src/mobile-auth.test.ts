import { describe, expect, it } from "vitest";
import { mobileRedirect, parseAuthorizeParams, pkceChallenge, verifyPkce } from "./mobile-auth";

const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const valid = { response_type: "code", client_id: "nexus-android", redirect_uri: "nexus://auth", code_challenge_method: "S256", code_challenge: challenge, state: "abc" };

describe("PKCE", () => {
  it("matches the RFC 7636 appendix B vector", () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    expect(pkceChallenge(verifier)).toBe(challenge);
    expect(verifyPkce(verifier, challenge)).toBe(true);
    expect(verifyPkce(verifier + "x", challenge)).toBe(false);
    expect(verifyPkce(verifier, "short")).toBe(false);
  });
});

describe("authorize parameters", () => {
  it("accepts the exact expected request", () => {
    expect(parseAuthorizeParams(valid)).toMatchObject({ state: "abc", code_challenge: challenge });
  });
  it("rejects anything else", () => {
    const bad: Record<string, unknown>[] = [
      { ...valid, redirect_uri: "nexus://auth/" },
      { ...valid, redirect_uri: "https://evil.test" },
      { ...valid, client_id: "other" },
      { ...valid, response_type: "token" },
      { ...valid, code_challenge_method: "plain" },
      { ...valid, code_challenge: "short" },
      { ...valid, code_challenge: "!".repeat(43) },
      { ...valid, code_challenge: "a".repeat(129) },
      { ...valid, state: "" },
      { ...valid, state: "s".repeat(201) },
      { ...valid, state: ["a", "b"] },
      { ...valid, state: undefined },
    ];
    for (const input of bad) expect(parseAuthorizeParams(input as never)).toBeNull();
  });
  it("builds the app link", () => {
    expect(mobileRedirect({ code: "c", state: "s t" })).toBe("nexus://auth?code=c&state=s+t");
    expect(mobileRedirect({ error: "access_denied", state: "s" })).toBe("nexus://auth?error=access_denied&state=s");
  });
});
