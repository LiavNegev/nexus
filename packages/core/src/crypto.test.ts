import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, generateKey, parseKey } from "./crypto";

describe("crypto", () => {
  const key = parseKey(generateKey());

  it("round-trips text, including Hebrew", () => {
    const secret = "סיסמה-123 / p@ss";
    expect(decryptSecret(encryptSecret(secret, key), key)).toBe(secret);
  });

  it("produces a different ciphertext each time", () => {
    expect(encryptSecret("same", key)).not.toBe(encryptSecret("same", key));
  });

  it("rejects a tampered payload", () => {
    const parts = encryptSecret("secret", key).split(":");
    parts[3] = Buffer.from("tampered").toString("base64");
    expect(() => decryptSecret(parts.join(":"), key)).toThrow();
  });

  it("rejects the wrong key", () => {
    const other = parseKey(generateKey());
    expect(() => decryptSecret(encryptSecret("secret", key), other)).toThrow();
  });

  it("rejects a key of the wrong length", () => {
    expect(() => parseKey(Buffer.from("short").toString("base64"))).toThrow(/32 bytes/);
  });
});
