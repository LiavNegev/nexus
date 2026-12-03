import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { ensureInstances } from "./authz";

/**
 * Invite-only registration (ADR-004). The token is 32 random bytes (base64url) and only its
 * SHA-256 hex is stored, so a database leak does not leak working invite links.
 */

const { invites, user, account } = schema;
type Role = "admin" | "member";

export const DEFAULT_INVITE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export interface InviteView {
  id: string;
  email: string | null;
  role: Role;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  usedBy: { id: string; name: string; email: string } | null;
}

export async function createInvite(
  db: Database,
  input: { createdBy: string; email?: string | null; role?: Role; expiresInDays?: number; now?: Date },
): Promise<{ invite: InviteView; token: string }> {
  const { token, hash } = newToken();
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + (input.expiresInDays ?? DEFAULT_INVITE_DAYS) * DAY_MS);
  const [row] = await db
    .insert(invites)
    .values({ tokenHash: hash, email: input.email ? input.email.trim().toLowerCase() : null, role: input.role ?? "member", createdBy: input.createdBy, expiresAt })
    .returning();
  if (!row) throw new Error("invite insert returned no row");
  return { invite: { id: row.id, email: row.email, role: row.role, createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt.toISOString(), usedAt: null, usedBy: null }, token };
}

export async function listInvites(db: Database): Promise<InviteView[]> {
  const rows = await db
    .select({ invite: invites, usedByName: user.name, usedByEmail: user.email })
    .from(invites)
    .leftJoin(user, eq(user.id, invites.usedBy))
    .orderBy(desc(invites.createdAt));
  return rows.map(({ invite, usedByName, usedByEmail }) => ({
    id: invite.id,
    email: invite.email,
    role: invite.role,
    createdAt: invite.createdAt.toISOString(),
    expiresAt: invite.expiresAt.toISOString(),
    usedAt: invite.usedAt?.toISOString() ?? null,
    usedBy: invite.usedBy && usedByName !== null && usedByEmail !== null ? { id: invite.usedBy, name: usedByName, email: usedByEmail } : null,
  }));
}

/** Returns the removed invite's id, or null when there is none. */
export async function revokeInvite(db: Database, inviteId: string): Promise<boolean> {
  if (!UUID.test(inviteId)) return false;
  const rows = await db.delete(invites).where(eq(invites.id, inviteId)).returning({ id: invites.id });
  return rows.length > 0;
}

/** A still-usable invite, or null (unknown, used or expired: all look the same). */
export async function checkInvite(db: Database, token: string): Promise<{ email: string | null; expiresAt: string } | null> {
  const [row] = await db
    .select({ email: invites.email, expiresAt: invites.expiresAt })
    .from(invites)
    .where(and(eq(invites.tokenHash, hashToken(token)), isNull(invites.usedAt), gt(invites.expiresAt, sql`now()`)))
    .limit(1);
  return row ? { email: row.email, expiresAt: row.expiresAt.toISOString() } : null;
}

export type AcceptResult =
  | { ok: true; userId: string; role: Role; inviteId: string }
  | { ok: false; error: "not_found" | "email_mismatch" | "email_taken" };

/**
 * Consumes the invite and creates the account in one transaction. The invite is claimed
 * with a single conditional UPDATE, so two simultaneous requests cannot both win. A failure
 * after the claim (e-mail already registered) rolls the claim back.
 * `passwordHash` comes from better-auth's hasher so the normal sign-in accepts it.
 */
export async function acceptInvite(
  db: Database,
  input: { token: string; name: string; email: string; passwordHash: string },
): Promise<AcceptResult> {
  const email = input.email.trim().toLowerCase();
  const tokenHash = hashToken(input.token);
  try {
    const result = await db.transaction(async (tx): Promise<AcceptResult> => {
      const [claimed] = await tx
        .update(invites)
        .set({ usedAt: sql`now()` })
        .where(
          and(
            eq(invites.tokenHash, tokenHash),
            isNull(invites.usedAt),
            gt(invites.expiresAt, sql`now()`),
            sql`(${invites.email} is null or lower(${invites.email}) = ${email})`,
          ),
        )
        .returning({ id: invites.id, role: invites.role });
      if (!claimed) {
        const [open] = await tx
          .select({ id: invites.id })
          .from(invites)
          .where(and(eq(invites.tokenHash, tokenHash), isNull(invites.usedAt), gt(invites.expiresAt, sql`now()`)))
          .limit(1);
        return { ok: false, error: open ? "email_mismatch" : "not_found" };
      }
      const userId = randomUUID();
      await tx.insert(user).values({ id: userId, name: input.name.trim(), email, emailVerified: false, role: claimed.role });
      await tx.insert(account).values({ id: randomUUID(), accountId: userId, providerId: "credential", userId, password: input.passwordHash });
      await tx.update(invites).set({ usedBy: userId }).where(eq(invites.id, claimed.id));
      return { ok: true, userId, role: claimed.role, inviteId: claimed.id };
    });
    if (result.ok) await ensureInstances(db, result.userId);
    return result;
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "email_taken" };
    throw error;
  }
}

export type ClaimResult = { ok: true; role: Role; inviteId: string } | { ok: false; error: "not_found" | "email_mismatch" };

/**
 * Sign-in with Google creates the user inside better-auth, so the invite is claimed first (same
 * single conditional UPDATE as acceptInvite: unused, unexpired, e-mail matches when restricted)
 * and `finishGoogleInvite` records who used it once the user row exists.
 */
export async function claimInvite(db: Database, input: { token: string; email: string }): Promise<ClaimResult> {
  const email = input.email.trim().toLowerCase();
  const tokenHash = hashToken(input.token);
  const [claimed] = await db
    .update(invites)
    .set({ usedAt: sql`now()` })
    .where(and(eq(invites.tokenHash, tokenHash), isNull(invites.usedAt), gt(invites.expiresAt, sql`now()`), sql`(${invites.email} is null or lower(${invites.email}) = ${email})`))
    .returning({ id: invites.id, role: invites.role });
  if (claimed) return { ok: true, role: claimed.role, inviteId: claimed.id };
  const [open] = await db
    .select({ id: invites.id })
    .from(invites)
    .where(and(eq(invites.tokenHash, tokenHash), isNull(invites.usedAt), gt(invites.expiresAt, sql`now()`)))
    .limit(1);
  return { ok: false, error: open ? "email_mismatch" : "not_found" };
}

export async function finishGoogleInvite(db: Database, inviteId: string, userId: string): Promise<void> {
  await db.update(invites).set({ usedBy: userId }).where(eq(invites.id, inviteId));
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return (e?.code ?? e?.cause?.code) === "23505";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
