import "server-only";
import { clientIp, recordAudit, type AuditAction, type AuditMeta } from "@panel/core/audit";
import { getUser } from "@panel/core/users";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { getAuth } from "./auth";

/** Audit lines must never make a sign-in fail (same rule as lib/auth.ts). */
export async function auditSafe(request: Request, actorId: string | null, action: AuditAction, target: string | null, meta?: AuditMeta): Promise<void> {
  try {
    await recordAudit(getDb(), { actorId, action, target, meta, ip: clientIp(request.headers) });
  } catch (error) {
    console.error(`Audit write failed for ${action}:`, error instanceof Error ? error.message : "unknown error");
  }
}

/**
 * Creates the bearer session for the Android app, exactly like the PKCE exchange does.
 * The bearer plugin accepts the raw session token and verifies it against the database.
 */
export async function issueMobileSession(request: Request, userId: string): Promise<{ accessToken: string; expiresAt: string; user: NonNullable<Awaited<ReturnType<typeof getUser>>> } | null> {
  const db = getDb();
  const user = await getUser(db, userId);
  if (!user) return null;
  const { internalAdapter } = await getAuth().$context;
  const session = await internalAdapter.createSession(userId, false, { userAgent: "Nexus Android", ipAddress: clientIp(request.headers) ?? "" });
  return { accessToken: session.token, expiresAt: session.expiresAt.toISOString(), user };
}

export const noStore = { "Cache-Control": "no-store" };

export const tokenResponse = (issued: NonNullable<Awaited<ReturnType<typeof issueMobileSession>>>, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ ...extra, access_token: issued.accessToken, token_type: "Bearer", expires_at: issued.expiresAt, user: issued.user }, { headers: noStore });
