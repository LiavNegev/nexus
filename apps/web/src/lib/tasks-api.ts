import "server-only";
import { GoogleError } from "@panel/core/google-calendar";
import { TasksError } from "@panel/core/tasks-store";
import { NextResponse } from "next/server";
import { z } from "zod";

const listId = z.string().min(1).max(200);
export const parseId = (value: string) => listId.safeParse(value);

const title = z.string().trim().min(1).max(1024);
const notes = z.string().max(8192).nullable();
/** YYYY-MM-DD that is a real calendar day. */
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => new Date(`${value}T00:00:00Z`).toISOString().startsWith(value));

export const listTitleSchema = z.strictObject({ title: z.string().trim().min(1).max(200) });

export const taskInputSchema = z.strictObject({
  title,
  notes: notes.optional(),
  due: date.nullable().optional(),
  parentId: listId.nullable().optional(),
});

export const taskPatchSchema = z
  .strictObject({
    title: title.optional(),
    notes: notes.optional(),
    due: date.nullable().optional(),
    status: z.enum(["needsAction", "completed"]).optional(),
    moveToListId: listId.optional(),
    previousTaskId: listId.nullable().optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined));

export const invalidBody = () => NextResponse.json({ error: "invalid_body" }, { status: 400 });

/** Turns a failure in the Tasks store into a response; Google's own error text is only logged. */
export function tasksErrorResponse(error: unknown): Response {
  if (error instanceof TasksError) {
    return NextResponse.json({ error: error.code }, { status: error.code === "not_found" ? 404 : 409 });
  }
  if (error instanceof GoogleError) {
    console.error("[tasks] Google error:", error.status, error.code, error.message);
    return NextResponse.json({ error: "google_error" }, { status: 502 });
  }
  console.error("[tasks] unexpected error:", error);
  return NextResponse.json({ error: "failed" }, { status: 500 });
}
