import { acknowledgeIssue, removeIssueAcks } from "@panel/core/server-issues-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerOverview } from "@/lib/server-data";
import { withAdmin } from "@/lib/session";

const keySchema = z.string().min(3).max(300);
const ackSchema = z.object({ issueKey: keySchema, signature: z.string().min(1).max(300) });
const undoSchema = z.object({ issueKey: keySchema });

/**
 * Acknowledge an issue in the state the caller saw. The state is checked against the current one:
 * if the issue changed in the meantime (worse, a new crash) the caller gets 409 and must look again,
 * so an acknowledgement never silently covers something the person did not see.
 */
export function POST(request: Request) {
  return withAdmin(async (user) => {
    const body = ackSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const { issues } = await getServerOverview(user.id);
    const issue = issues.find((i) => i.key === body.data.issueKey);
    if (!issue) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (issue.signature !== body.data.signature) return NextResponse.json({ error: "issue_changed" }, { status: 409 });
    await acknowledgeIssue(getDb(), user.id, { issueKey: issue.key, signature: issue.signature, severity: issue.severity });
    return NextResponse.json({ ok: true });
  });
}

/** Undo: the issue is active again. */
export function DELETE(request: Request) {
  return withAdmin(async (user) => {
    const body = undoSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    await removeIssueAcks(getDb(), user.id, [body.data.issueKey]);
    return NextResponse.json({ ok: true });
  });
}
