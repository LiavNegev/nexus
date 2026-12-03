import { describe, expect, it } from "vitest";
import { checkPasswordStrength } from "./password-strength";

const reasons = (password: string, context = {}) => {
  const result = checkPasswordStrength(password, context);
  return result.ok ? [] : result.reasons;
};

describe("checkPasswordStrength", () => {
  it("accepts a normal mixed password and a long all-lower-case passphrase", () => {
    expect(checkPasswordStrength("Tr1cky-Horse")).toEqual({ ok: true });
    expect(checkPasswordStrength("correct-horse-battery")).toEqual({ ok: true });
    expect(checkPasswordStrength("purpleelephantsdance")).toEqual({ ok: true });
  });

  it("rejects short and over-long passwords", () => {
    expect(reasons("Ab1!")).toContain("too_short");
    expect(reasons("a".repeat(201) + "1B")).toContain("too_long");
  });

  it("wants two character classes unless the password is 16+ long", () => {
    expect(reasons("onlylowercase")).toEqual(["too_simple"]);
    expect(reasons("1234567891011")).toContain("too_simple");
    expect(reasons("onlylowercaseletters")).toEqual([]);
  });

  it("rejects well-known passwords, also with digits tacked on and in other case", () => {
    expect(reasons("password123")).toContain("common");
    expect(reasons("PASSWORD123")).toContain("common");
    expect(reasons("Qwertyuiop!")).toContain("common");
    expect(reasons("aaaaaaaaaaaaaaaaaa")).toContain("common");
  });

  it("rejects passwords built from the person's own details (3+ characters, any case)", () => {
    const context = { email: "dana.levi@example.test", name: "Dana Levi", username: "dl-home" };
    expect(reasons("My-DANA.LEVI-1999", context)).toContain("contains_personal");
    expect(reasons("Xx-levi-xX-77", context)).toContain("contains_personal");
    expect(reasons("Totally-unrelated-9", context)).toEqual([]);
  });

  it("ignores very short personal details", () => {
    expect(reasons("Zebra-crossing-12", { name: "Zé", username: "zz" })).toEqual([]);
  });
});
