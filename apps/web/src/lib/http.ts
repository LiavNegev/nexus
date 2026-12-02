import "server-only";
import { clientIp } from "@panel/core/audit";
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
