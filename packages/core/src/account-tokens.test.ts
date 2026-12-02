import { generateKey } from "./crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { protectIdToken, revealIdToken } from "./account-tokens";

beforeAll(() => {
  process.env.APP_ENCRYPTION_KEY = generateKey();
});

describe("account id token protection", () => {
  it("encrypts on the way in and decrypts on the way out", () => {
    const stored = protectIdToken("header.payload.signature") as string;
    expect(stored).not.toContain("payload");
    expect(stored.startsWith("v1:")).toBe(true);
    expect(revealIdToken(stored)).toBe("header.payload.signature");
  });
  it("does not double-encrypt and leaves empty or legacy values alone", () => {
    const once = protectIdToken("x.y.z") as string;
    expect(protectIdToken(once)).toBe(once);
    expect(protectIdToken(null)).toBeNull();
    expect(protectIdToken(undefined)).toBeUndefined();
    expect(revealIdToken("x.y.z")).toBe("x.y.z");
  });
});
