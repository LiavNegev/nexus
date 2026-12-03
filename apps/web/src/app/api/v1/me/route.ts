import { googleLoginStatus } from "@panel/core/google-login";
import { schema, getDb } from "@panel/db";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { LOCALE_COOKIE } from "@/i18n/config";
import { readJson } from "@/lib/http";
import { withUser, type SessionUser } from "@/lib/session";

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    locale: z.enum(["he", "en"]).optional(),
    theme: z.enum(["system", "light", "dark"]).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, "empty");

function meBody(user: SessionUser) {
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt, locale: user.locale, theme: user.theme },
    features: { googleLogin: googleLoginStatus().enabled },
  };
}

export function GET() {
  return withUser(async (user) => NextResponse.json(meBody(user)));
}

/** Own display name, language and theme only; role and e-mail are never writable here. */
export function PATCH(request: Request) {
  return withUser(async (user) => {
    const body = await readJson(request, updateSchema);
    if (body instanceof Response) return body;
    await getDb().update(schema.user).set({ ...body, updatedAt: new Date() }).where(eq(schema.user.id, user.id));
    const next: SessionUser = { ...user, ...body };
    const response = NextResponse.json(meBody(next));
    // The cookie is the fallback before sign-in and for the sign-in page itself.
    if (body.locale) response.cookies.set(LOCALE_COOKIE, body.locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    return response;
  });
}
