import "server-only";
import type { AuditAction, AuditMeta } from "@panel/core/audit";
import { callHost, HostUnavailableError, type HostAnswer } from "@panel/core/server-host";
import { NextResponse } from "next/server";
import { audit, jsonError, rateLimited } from "./http";
import type { SessionUser } from "./session";

/** Plenty for a person, little for a script. Reading (GET) only has the general API limit, so polling is fine. */
const ACTION_LIMIT = { windowMs: 60_000, max: 20 };
export const actionLimited = (request: Request) => rateLimited(request, "server-action", ACTION_LIMIT);

/** Same shape Docker, the allow-listed Docker proxy and the host service accept for a container name or id. */
export const CONTAINER_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,199}$/;

/** Working out a plan measures folders on the disk, which can take a while. */
export const PLAN_TIMEOUT_MS = 60_000;

/** Passes a question on to the host service; 503 when it is not there. */
export async function askHost(...args: Parameters<typeof callHost>): Promise<Response> {
  const answer = await hostAnswer(...args);
  return answer ? NextResponse.json(answer.body, { status: answer.status }) : jsonError("host_unavailable", 503);
}

async function hostAnswer(...args: Parameters<typeof callHost>): Promise<HostAnswer | null> {
  try {
    return await callHost(...args);
  } catch (error) {
    if (!(error instanceof HostUnavailableError)) throw error;
    return null;
  }
}

export interface HostActionOptions {
  segments: readonly string[];
  body?: unknown;
  action: AuditAction;
  target: string | null;
  meta?: AuditMeta;
  timeoutMs?: number;
}

/** Starts a job on the host and writes the audit line, also when the host refused. */
export async function startHostJob(request: Request, user: SessionUser, options: HostActionOptions): Promise<Response> {
  const answer = await hostAnswer("POST", options.segments, { body: options.body, timeoutMs: options.timeoutMs ?? 20_000 });
  const reply = (answer?.body ?? { error: "host_unavailable" }) as { jobId?: string; error?: string };
  await audit(request, user.id, options.action, options.target, {
    ...options.meta,
    result: reply.error ?? "started",
    ...(reply.jobId && !reply.error ? { jobId: reply.jobId } : {}),
  });
  return NextResponse.json(reply, { status: answer?.status ?? 503 });
}
