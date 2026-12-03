import { emailInUse } from "@panel/core/account-settings";
import { cancelEmailChange, createEmailChange, setEmailDirectly } from "@panel/core/email-change";
import { emailChangeMail, mailConfigured, sendMail } from "@panel/core/mailer";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, internalError, jsonError, panelBaseUrl, rateLimited, readJson } from "@/lib/http";
import { requireFreshAuth } from "@/lib/fresh-auth";
import { withUser } from "@/lib/session";

const bodySchema = z.object({ email: z.email().max(200), currentPassword: z.string().min(1).max(200) }).strict();

/** Sensitive, like the password routes: a few tries a minute per address, on top of the wrong-password lockout. */
const LIMIT = { windowMs: 60_000, max: 10 };

/**
 * Own e-mail only (the caller's session decides whose; there is no user id in the body).
 * With SMTP the change waits for the link sent to the new address; without it the change is
 * applied now and audited, since nothing can prove the address belongs to the person.
 */
export function POST(request: Request) {
  return withUser(async (user) => {
    const limited = rateLimited(request, "me-email", LIMIT);
    if (limited) return limited;
    const body = await readJson(request, bodySchema);
    if (body instanceof Response) return body;
    const email = body.email.trim().toLowerCase();

    const fresh = await requireFreshAuth(user.id, body.currentPassword);
    if (fresh === "locked") return jsonError("rate_limited", 429);
    if (fresh !== "ok") return jsonError("wrong_password", 403);

    const db = getDb();
    if (email === user.email.toLowerCase()) return NextResponse.json({ status: "changed", email: user.email });
    if (await emailInUse(db, email, user.id)) return jsonError("email_taken", 409);

    if (mailConfigured()) {
      const { token } = await createEmailChange(db, { userId: user.id, email });
      const link = `${panelBaseUrl(request)}/api/v1/me/email/verify?token=${encodeURIComponent(token)}`;
      try {
        await sendMail({ to: email, ...emailChangeMail(user.locale ?? "he", link) });
      } catch (error) {
        // Never log the SMTP URL or the link; the reason alone is enough to debug a mail server.
        console.error("E-mail change: sending failed:", error instanceof Error ? error.message : "unknown error");
        await cancelEmailChange(db, user.id);
        return internalError();
      }
      await audit(request, user.id, "user.email_change_requested", `user:${user.id}`, { to: email });
      return NextResponse.json({ status: "verification_sent", email });
    }

    const result = await setEmailDirectly(db, user.id, email);
    if (!result.ok) return result.error === "email_taken" ? jsonError("email_taken", 409) : internalError();
    await audit(request, user.id, "user.email_change", `user:${user.id}`, { from: result.previousEmail, to: email, verified: false });
    return NextResponse.json({ status: "changed", email });
  });
}
