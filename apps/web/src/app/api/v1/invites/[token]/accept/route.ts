import { googleLoginStatus } from "@panel/core/google-login";
import { recordAudit } from "@panel/core/audit";
import { acceptInvite, checkInvite } from "@panel/core/invites";
import { getRegistrationMode } from "@panel/core/registration";
import { getUser } from "@panel/core/users";
import { getDb } from "@panel/db";
import { hashPassword } from "better-auth/crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { LIMITS } from "@panel/core/rate-limit";
import { jsonError, notFoundResponse, rateLimited, readJson, requestIp } from "@/lib/http";

const bodySchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    email: z.email().max(200),
    password: z.string().min(10).max(200),
  })
  .strict();

/**
 * Public by contract. Creates the account from the invite, then signs in through
 * better-auth so the session cookie is set exactly as for a normal login.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const limited = rateLimited(request, "invite", LIMITS.invite);
  if (limited) return limited;
  const { token } = await params;
  if (token.length < 20 || token.length > 200) return notFoundResponse();
  const body = await readJson(request, bodySchema);
  if (body instanceof Response) return body;

  const db = getDb();
  // "Closed" means no new accounts at all, invites included (ADR-021).
  if ((await getRegistrationMode(db)) === "closed") return jsonError("registration_closed", 403);
  // Cheap pre-check so a bad token costs no password hashing.
  if (!(await checkInvite(db, token))) return notFoundResponse();

  const result = await acceptInvite(db, { token, name: body.name, email: body.email, passwordHash: await hashPassword(body.password) });
  if (!result.ok) {
    if (result.error === "not_found") return notFoundResponse();
    if (result.error === "email_taken") return jsonError("email_taken", 409);
    return jsonError("email_mismatch", 400);
  }
  await recordAudit(db, { actorId: result.userId, action: "invite.accept", target: `invite:${result.inviteId}`, meta: { role: result.role }, ip: requestIp(request) });

  const signedIn = await getAuth().api.signInEmail({ body: { email: body.email.toLowerCase(), password: body.password }, headers: request.headers, asResponse: true });
  const response = NextResponse.json(
    {
      user: { id: result.userId, name: body.name.trim(), email: body.email.toLowerCase(), role: result.role, createdAt: (await getUser(db, result.userId))?.createdAt ?? new Date().toISOString(), locale: null, theme: "system", username: null, timeFormat: "24h", dateFormat: "dmy", weekStart: "sunday" },
      features: { googleLogin: googleLoginStatus().enabled },
    },
    { status: 201 },
  );
  // Carry the session cookie(s) better-auth set over to our response.
  for (const cookie of signedIn.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
  return response;
}
