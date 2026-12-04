import { describe, expect, it } from "vitest";
import { clientIp } from "./audit";
import { hashToken, newToken } from "./invites";

describe("invite tokens", () => {
  it("are 32 random bytes in base64url and stored only as a SHA-256 hex", () => {
    const { token, hash } = newToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashToken(token));
    expect(hash).not.toContain(token);
  });

  it("are unique", () => {
    expect(newToken().token).not.toBe(newToken().token);
  });
});

describe("clientIp", () => {
  it("is the TCP peer recorded by the web server, not a forwarded header", () => {
    expect(clientIp(new Headers({ "x-nexus-peer": "203.0.113.7", "x-forwarded-for": "10.0.0.1" }))).toBe("203.0.113.7");
  });
  it("is null without the peer", () => {
    expect(clientIp(new Headers())).toBeNull();
  });
});
