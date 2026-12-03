/**
 * Strength check for new passwords (ADR-021): registration and password change.
 * Pure on purpose: the web routes and the unit tests call the same function, and the UI
 * translates the reason keys, so no wording lives here.
 *
 * It is a floor, not a score: long enough, not one lazy character class, not a well-known
 * password, and not built from the person's own name, e-mail or username.
 */

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;
/** A long passphrase is strong even when it is all lower-case words. */
const LONG_ENOUGH = 16;

export type PasswordReason = "too_short" | "too_long" | "too_simple" | "common" | "contains_personal";

export type PasswordCheck = { ok: true } | { ok: false; reasons: PasswordReason[] };

export interface PasswordContext {
  email?: string | null;
  name?: string | null;
  username?: string | null;
}

/** Passwords that appear at the top of every leaked-password list (10+ characters, since shorter ones fail anyway). */
const COMMON = new Set([
  "password12",
  "password123",
  "password1234",
  "password12345",
  "passw0rd123",
  "1234567890",
  "12345678910",
  "123456789012",
  "0123456789",
  "qwertyuiop",
  "qwerty1234",
  "qwerty12345",
  "qwertyuiop123",
  "1q2w3e4r5t",
  "1qaz2wsx3edc",
  "abcdefghij",
  "abcd123456",
  "iloveyou12",
  "iloveyou123",
  "letmein123",
  "welcome123",
  "welcome1234",
  "administrator",
  "admin12345",
  "admin123456",
  "changeme123",
  "changeme12",
  "football123",
  "baseball123",
  "monkey1234",
  "dragon1234",
  "superman123",
  "trustno1234",
  "master12345",
  "internet123",
  "password!1",
  "p@ssw0rd123",
  "p@ssword123",
  "123456789a",
  "a123456789",
  "asdfghjkl1",
  "asdfghjkl123",
  "zxcvbnm123",
  "000000000000",
  "111111111111",
  "aaaaaaaaaa",
  "1111111111",
  "0000000000",
  "nexuspanel",
  "homepanel1",
]);

function classes(password: string): number {
  return [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((re) => re.test(password)).length;
}

/** Fragments of the person's own details that must not appear in the password (3+ characters only). */
function personalFragments(context: PasswordContext): string[] {
  const parts: string[] = [];
  const local = context.email?.split("@")[0];
  if (local) parts.push(local);
  if (context.username) parts.push(context.username);
  if (context.name) {
    parts.push(context.name);
    // "Dana Levi" also rules out "dana" and "levi" on their own.
    parts.push(...context.name.split(/\s+/));
  }
  return [...new Set(parts.map((part) => part.trim().toLowerCase()).filter((part) => part.length >= 3))];
}

export function checkPasswordStrength(password: string, context: PasswordContext = {}): PasswordCheck {
  const reasons: PasswordReason[] = [];
  if (password.length < PASSWORD_MIN) reasons.push("too_short");
  if (password.length > PASSWORD_MAX) reasons.push("too_long");
  if (password.length >= PASSWORD_MIN && password.length < LONG_ENOUGH && classes(password) < 2) reasons.push("too_simple");
  const lower = password.toLowerCase();
  // Also catch the common trick of a known word plus a few digits or symbols at the end.
  const stem = lower.replace(/[0-9!@#$%^&*._-]+$/, "");
  if (COMMON.has(lower) || (stem.length >= 6 && COMMON.has(stem)) || /^(.)\1+$/.test(password)) reasons.push("common");
  if (personalFragments(context).some((fragment) => lower.includes(fragment))) reasons.push("contains_personal");
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}
