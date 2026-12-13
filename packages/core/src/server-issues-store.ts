import { schema, type Database } from "@panel/db";
import { and, eq, inArray } from "drizzle-orm";
import type { IssueAck, IssueSeverity } from "./server-issues";

const { serverIssueAcks } = schema;

/** One user's acknowledgements (they are per person: one admin's "seen it" is not another's). */
export async function listIssueAcks(db: Database, userId: string): Promise<IssueAck[]> {
  return db
    .select({ issueKey: serverIssueAcks.issueKey, signature: serverIssueAcks.signature, severity: serverIssueAcks.severity })
    .from(serverIssueAcks)
    .where(eq(serverIssueAcks.userId, userId));
}

/** Acknowledges the issue in the state it is in now; a later state replaces the row. */
export async function acknowledgeIssue(db: Database, userId: string, ack: { issueKey: string; signature: string; severity: IssueSeverity }): Promise<void> {
  await db
    .insert(serverIssueAcks)
    .values({ userId, ...ack })
    .onConflictDoUpdate({
      target: [serverIssueAcks.userId, serverIssueAcks.issueKey],
      set: { signature: ack.signature, severity: ack.severity, ackedAt: new Date() },
    });
}

export async function removeIssueAcks(db: Database, userId: string, issueKeys: readonly string[]): Promise<void> {
  if (issueKeys.length === 0) return;
  await db.delete(serverIssueAcks).where(and(eq(serverIssueAcks.userId, userId), inArray(serverIssueAcks.issueKey, [...issueKeys])));
}
