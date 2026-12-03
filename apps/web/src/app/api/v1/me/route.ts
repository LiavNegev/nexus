import { googleLoginStatus } from "@panel/core/google-login";
import { updateProfile, USERNAME_PATTERN } from "@panel/core/account-settings";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { LOCALE_COOKIE } from "@/i18n/config";
import { jsonError, readJson } from "@/lib/http";
import { withUser, type SessionUser } from "@/lib/session";

/**
 * `.strict()` is a security rule, not tidiness: this route has no user id, e-mail or role
 * input, so a person can only ever change their own display settings. Anything else is a 400.
 */
const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    // Typed in any case, stored lower-case; null removes it.
    username: z.string().trim().toLowerCase().regex(USERNAME_PATTERN).nullable().optional(),
    locale: z.enum(["he", "en"]).optional(),
    theme: z.enum(["system", "light", "dark"]).optional(),
    timeFormat: z.enum(["24h", "12h"]).optional(),
    dateFormat: z.enum(["dmy", "mdy", "ymd"]).optional(),
    weekStart: z.enum(["sunday", "monday"]).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, "empty");

function meBody(user: SessionUser) {
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      locale: user.locale,
      theme: user.theme,
      username: user.username,
      timeFormat: user.timeFormat,
      dateFormat: user.dateFormat,
      weekStart: user.weekStart,
    },
    features: { googleLogin: googleLoginStatus().enabled },
  };
}

export function GET() {
  return withUser(async (user) => NextResponse.json(meBody(user)));
}

/** Own profile and display settings only; role and e-mail are never writable here (e-mail has its own route). */
export function PATCH(request: Request) {
  return withUser(async (user) => {
    const body = await readJson(request, updateSchema);
    if (body instanceof Response) return body;
    // A taken username is caught from the unique index, so two simultaneous claims cannot both succeed.
    const result = await updateProfile(getDb(), user.id, body);
    if (!result.ok) return jsonError(result.error, 409);
    const { username, ...rest } = body;
    const next: SessionUser = { ...user, ...rest, ...(username !== undefined ? { username } : {}) };
    const response = NextResponse.json(meBody(next));
    // The cookie is the fallback before sign-in and for the sign-in page itself.
    if (body.locale) response.cookies.set(LOCALE_COOKIE, body.locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    return response;
  });
}
