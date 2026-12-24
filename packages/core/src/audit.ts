import { desc, eq, lt } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { resolveClientIp } from "./client-ip";

/**
 * Append-only record of sensitive actions (ADR-014). `meta` must never hold secrets:
 * no passwords, tokens, invite links or credentials; ids and plain labels only.
 */

const { auditLog, user } = schema;

export type AuditMeta = Record<string, string | number | boolean | null>;

export type AuditAction =
  | "invite.create"
  | "invite.revoke"
  | "invite.accept"
  | "user.role_change"
  | "user.delete"
  | "user.two_factor_reset"
  | "share.create"
  | "share.update"
  | "share.delete"
  | "instance.rename"
  | "auth.sign_in"
  | "auth.sign_in_failed"
  | "auth.sign_out"
  | "auth.password_change"
  | "auth.register"
  | "user.email_change"
  | "user.email_change_requested"
  | "settings.registration"
  | "auth.account_linked"
  | "auth.account_unlinked"
  | "auth.mobile_token_issued"
  | "auth.mobile_login"
  | "calendar.mobile_oauth_handoff"
  | "auth.mobile_login_failed"
  | "auth.mobile_token_revoked"
  | "auth.two_factor_challenge"
  | "auth.two_factor_enabled"
  | "auth.two_factor_disabled"
  | "auth.backup_codes_regenerated"
  | "finance.connection_create"
  | "finance.connection_update"
  | "finance.connection_delete"
  | "calendar.account_save"
  | "calendar.account_disconnect"
  | "calendar.oauth_connect"
  | "smart_home.connection_save"
  | "smart_home.connection_delete"
  | "server.container_action"
  | "server.update_container"
  | "server.update_all"
  | "server.update_component"
  | "server.update_check"
  | "server.debian_upgrade"
  | "server.power"
  | "app.install"
  | "app.uninstall"
  | "app.action";

export interface AuditInput {
  actorId: string | null;
  action: AuditAction;
  target?: string | null;
  meta?: AuditMeta;
  ip?: string | null;
}

export async function recordAudit(db: Database, input: AuditInput): Promise<void> {
  await db.insert(auditLog).values({
    actorId: input.actorId,
    action: input.action,
    target: input.target ?? null,
    meta: input.meta ?? {},
    ip: input.ip ?? null,
  });
}

/** The real client address for the audit log (see client-ip.ts); null when unknown. */
export function clientIp(headers: Pick<Headers, "get">): string | null {
  return resolveClientIp(headers);
}

export interface AuditEntryView {
  id: number;
  actor: { id: string; name: string; email: string } | null;
  action: string;
  target: string | null;
  meta: AuditMeta;
  ip: string | null;
  at: string;
}

/** Newest first; `before` is the smallest id of the previous page. */
export async function listAudit(db: Database, opts: { before?: number; limit?: number } = {}): Promise<AuditEntryView[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const rows = await db
    .select({ entry: auditLog, actorName: user.name, actorEmail: user.email })
    .from(auditLog)
    .leftJoin(user, eq(user.id, auditLog.actorId))
    .where(opts.before ? lt(auditLog.id, opts.before) : undefined)
    .orderBy(desc(auditLog.id))
    .limit(limit);
  return rows.map(({ entry, actorName, actorEmail }) => ({
    id: entry.id,
    actor: entry.actorId && actorName !== null && actorEmail !== null ? { id: entry.actorId, name: actorName, email: actorEmail } : null,
    action: entry.action,
    target: entry.target,
    meta: entry.meta,
    ip: entry.ip,
    at: entry.at.toISOString(),
  }));
}
