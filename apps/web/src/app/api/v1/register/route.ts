import { emailInUse } from "@panel/core/account-settings";
import { recordAudit } from "@panel/core/audit";
import { checkPasswordStrength } from "@panel/core/password-strength";
import { LIMITS } from "@panel/core/rate-limit";
import { getRegistrationMode } from "@panel/core/registration";
import { getUser } from "@panel/core/users";
import { googleLoginStatus } from "@panel/core/google-login";
import { getDb } from "@panel/db";
import { APIError } from "better-auth/api";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuth, runAsRegistration } from "@/lib/auth";
import { jsonError, rateLimited, readJson, requestIp } from "@/lib/http";

const bodySchema = z.object({ name: z.string().trim().min(1).max(80), email: z.email().max(200), password: z.string().min(10).max(200) }).strict();

/**
 * Public by contract, and only while the admin has set registration to "open". Creates a
 * member (never an admin) through better-auth, which also sets the session cookie.
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, "register", LIMITS.invite);
  if (limited) return limited;
  const db = getDb();
  if ((await getRegistrationMode(db)) !== "open") return jsonError("registration_closed", 403);
  const body = await readJson(request, bodySchema);
  if (body instanceof Response) return body;

  const email = body.email.trim().toLowerCase();
  const strength = checkPasswordStrength(body.password, { email, name: body.name });
  if (!strength.ok) return NextResponse.json({ error: "weak_password", reasons: strength.reasons }, { status: 400 });
  if (await emailInUse(db, email, "")) return jsonError("email_taken", 409);

  let signedUp: Response;
  try {
    signedUp = await runAsRegistration(() => getAuth().api.signUpEmail({ body: { name: body.name, email, password: body.password }, headers: request.headers, asResponse: true }));
  } catch (error) {
    // A simultaneous sign-up with the same address loses to the unique index.
    if (error instanceof APIError && (error.body as { code?: string } | undefined)?.code === "USER_ALREADY_EXISTS") return jsonError("email_taken", 409);
    throw error;
  }
  if (!signedUp.ok) return signedUp.status === 422 ? jsonError("email_taken", 409) : jsonError(signedUp.status === 403 ? "registration_closed" : "internal_error", signedUp.status === 403 ? 403 : 500);

  const created = (await signedUp.json().catch(() => null)) as { user?: { id?: string } } | null;
  const userId = created?.user?.id;
  if (!userId) return jsonError("internal_error", 500);
  await recordAudit(db, { actorId: userId, action: "auth.register", target: `user:${userId}`, meta: { role: "member" }, ip: requestIp(request) });

  const me = await getUser(db, userId);
  const response = NextResponse.json(
    {
      user: { id: userId, name: body.name.trim(), email, role: "member", createdAt: me?.createdAt ?? new Date().toISOString(), locale: null, theme: "system", username: null, timeFormat: "24h", dateFormat: "dmy", weekStart: "sunday" },
      features: { googleLogin: googleLoginStatus().enabled },
    },
    { status: 201 },
  );
  for (const cookie of signedUp.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
  return response;
}
