import "server-only";
import { clientIp, recordAudit, type AuditAction, type AuditMeta } from "@panel/core/audit";
import { getDb } from "@panel/db";
import { getLimiter, type RateLimitOptions } from "@panel/core/rate-limit";
import { clientKey } from "@panel/core/security";
import { NextResponse } from "next/server";
import type { z } from "zod";

export const jsonError = (error: string, status: number) => NextResponse.json({ error }, { status });
export const notFoundResponse = () => jsonError("not_found", 404);

/** Parses a JSON body against a zod schema; answers 400 on failure. */
export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T | Response> {
  const parsed = schema.safeParse(await request.json().catch(() => undefined));
  return parsed.success ? parsed.data : jsonError("invalid_body", 400);
}

export const requestIp = (request: Request) => clientIp(request.headers);

/** Where invite links point: the panel's main address, not whatever Host header arrived. */
export function panelBaseUrl(request: Request): string {
  const configured = process.env.BETTER_AUTH_URL || process.env.PANEL_URL;
  return (configured ?? new URL(request.url).origin).replace(/\/+$/, "");
}

/** One audit line for a sensitive action. `meta` must never hold secrets (ids and plain labels only). */
export async function audit(request: Request, actorId: string, action: AuditAction, target: string | null, meta?: AuditMeta): Promise<void> {
  await recordAudit(getDb(), { actorId, action, target, meta, ip: requestIp(request) });
}

export const internalError = () => jsonError("internal_error", 500);

/**
 * Per-address limit for one endpoint family. Returns the 429 response to send, or null to go on.
 * `name` picks the counter, so /invites and /auth/mobile/token do not share a budget.
 */
export function rateLimited(request: Request, name: string, limit: RateLimitOptions): Response | null {
  const result = getLimiter(name, limit).hit(clientKey(request.headers));
  if (result.allowed) return null;
  return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(result.retryAfterSec) } });
}
