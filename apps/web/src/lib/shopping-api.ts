import "server-only";
import { isSingleEmoji } from "@panel/core/shopping-emoji";
import { getShoppingData } from "@panel/core/shopping-store";
import { getDb, schema } from "@panel/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable();

/** Exactly one emoji; null switches back to the automatic one. */
const emoji = z.string().trim().refine(isSingleEmoji, "not_an_emoji").nullable();

export const itemCreateSchema = z.object({
  name: text(80),
  emoji: emoji.optional(),
  categoryId: z.uuid().nullable().optional(),
  quantity: optionalText(40).optional(),
  cycleDays: z.number().int().min(1).max(730).nullable().optional(),
});

export const itemPatchSchema = z.object({
  name: text(80).optional(),
  emoji: emoji.optional(),
  categoryId: z.uuid().nullable().optional(),
  quantity: optionalText(40).optional(),
  cycleDays: z.number().int().min(1).max(730).nullable().optional(),
  state: z.enum(["off", "needed", "in_cart"]).optional(),
});

export const categoryNameSchema = z.object({ name: text(40) });
export const categoryPatchSchema = z
  .object({ name: text(40).optional(), emoji: emoji.optional() })
  .refine((body) => body.name !== undefined || body.emoji !== undefined, "empty_patch");
export const categoryOrderSchema = z.object({ order: z.array(z.uuid()).max(200) });

/** Parses a JSON body against a schema; returns a 400 response on failure. */
export async function parseBody<T>(request: Request, bodySchema: z.ZodType<T>): Promise<T | Response> {
  const json = await request.json().catch(() => undefined);
  const parsed = bodySchema.safeParse(json);
  return parsed.success ? parsed.data : NextResponse.json({ error: "invalid_body" }, { status: 400 });
}

/** A category id sent by the client must belong to the same user. */
export async function ownsCategory(userId: string, categoryId: string | null | undefined): Promise<boolean> {
  if (!categoryId) return true;
  const [row] = await getDb()
    .select({ id: schema.shoppingCategories.id })
    .from(schema.shoppingCategories)
    .where(and(eq(schema.shoppingCategories.id, categoryId), eq(schema.shoppingCategories.userId, userId)))
    .limit(1);
  return row !== undefined;
}

/** Every shopping mutation answers with the full, fresh state. */
export async function shoppingResponse(userId: string): Promise<Response> {
  return NextResponse.json(await getShoppingData(getDb(), userId));
}

export function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string; cause?: { code?: string } } | null)?.code ?? (error as { cause?: { code?: string } } | null)?.cause?.code;
  return code === "23505";
}

export const badRequest = (error: string, status = 400) => NextResponse.json({ error }, { status });
