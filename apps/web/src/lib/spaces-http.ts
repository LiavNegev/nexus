import "server-only";
import type { SpaceError } from "@panel/core/spaces/store";
import { NextResponse } from "next/server";
import { z } from "zod";

const STATUS: Record<SpaceError, number> = { not_found: 404, version_conflict: 409, invalid_layout: 400, invalid_source: 400 };

/**
 * Maps a store failure to the contract's Error shape. Validation details stay in the server
 * log: the contract's Error schema only allows a short code, and the editor prevents invalid
 * states in the first place.
 */
export function spaceError(error: SpaceError, details?: string[]): Response {
  if (details?.length) console.warn(`spaces: ${error}: ${details.join("; ")}`);
  return NextResponse.json({ error }, { status: STATUS[error] });
}

export const createSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  icon: z.string().max(40).nullable().optional(),
  layout: z.unknown().optional(),
});

export const saveSchema = z.strictObject({
  baseVersion: z.number().int().min(1),
  layout: z.unknown().refine((v) => v !== undefined, "required"),
  name: z.string().trim().min(1).max(80).optional(),
  icon: z.string().max(40).nullable().optional(),
  sortOrder: z.number().int().optional(),
});

/** Parses a JSON body; a 400 response on failure. */
export async function parse<T>(request: Request, schema: z.ZodType<T>): Promise<T | Response> {
  const parsed = schema.safeParse(await request.json().catch(() => undefined));
  return parsed.success ? parsed.data : NextResponse.json({ error: "invalid_body" }, { status: 400 });
}
