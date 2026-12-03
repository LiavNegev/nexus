import { checkPasswordStrength } from "@panel/core/password-strength";
import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { requireFreshAuth } from "@/lib/fresh-auth";
import { internalError, jsonError, rateLimited, readJson } from "@/lib/http";
import { withUser } from "@/lib/session";

const bodySchema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(10).max(200) }).strict();

const LIMIT = { windowMs: 60_000, max: 10 };

/**
 * Own password only. better-auth does the change and, with revokeOtherSessions, ends every
 * other session of this user while the caller's own stays. Its "/change-password" after-hook
 * (lib/auth.ts) writes the audit line, so this route must not write a second one.
 */
export function POST(request: Request) {
  return withUser(async (user) => {
    const limited = rateLimited(request, "me-password", LIMIT);
    if (limited) return limited;
    const body = await readJson(request, bodySchema);
    if (body instanceof Response) return body;

    // The same re-check (with its lockout after repeated failures) as the other sensitive actions.
    const fresh = await requireFreshAuth(user.id, body.currentPassword);
    if (fresh === "locked") return jsonError("rate_limited", 429);
    if (fresh !== "ok") return jsonError("wrong_password", 403);

    const strength = checkPasswordStrength(body.newPassword, { email: user.email, name: user.name, username: user.username });
    if (!strength.ok) return NextResponse.json({ error: "weak_password", reasons: strength.reasons }, { status: 400 });

    let changed: Response;
    try {
      // better-auth ends every session of this user and starts a fresh one for the caller; that
      // new session cookie (and the bearer header for the app) must reach the caller, or they
      // would be signed out too.
      changed = await getAuth().api.changePassword({
        body: { currentPassword: body.currentPassword, newPassword: body.newPassword, revokeOtherSessions: true },
        headers: await headers(),
        asResponse: true,
      });
    } catch (error) {
      if (error instanceof APIError && (error.body as { code?: string } | undefined)?.code === "INVALID_PASSWORD") return jsonError("wrong_password", 403);
      console.error("Password change failed:", error instanceof Error ? error.message : "unknown error");
      return internalError();
    }
    if (!changed.ok) {
      const code = ((await changed.json().catch(() => null)) as { code?: string } | null)?.code;
      return code === "INVALID_PASSWORD" ? jsonError("wrong_password", 403) : internalError();
    }
    const response = new Response(null, { status: 204 });
    for (const cookie of changed.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
    const bearer = changed.headers.get("set-auth-token");
    if (bearer) response.headers.set("set-auth-token", bearer);
    return response;
  });
}
