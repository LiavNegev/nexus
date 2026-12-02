import { createTaskList, getTaskLists } from "@panel/core/tasks-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { invalidBody, listTitleSchema, tasksErrorResponse } from "@/lib/tasks-api";
import { withModule } from "@/lib/session";

/** The owner's Google task lists; `connected: false` until Google is connected with the Tasks scope. */
export function GET(request: Request) {
  return withModule(request, "tasks", "view", async ({ access }) => {
    try {
      return NextResponse.json(await getTaskLists(getDb(), access.ownerId));
    } catch (error) {
      return tasksErrorResponse(error);
    }
  });
}

export function POST(request: Request) {
  return withModule(request, "tasks", "edit", async ({ access }) => {
    const body = listTitleSchema.safeParse(await request.json().catch(() => undefined));
    if (!body.success) return invalidBody();
    try {
      return NextResponse.json(await createTaskList(getDb(), access.ownerId, body.data.title), { status: 201 });
    } catch (error) {
      return tasksErrorResponse(error);
    }
  });
}
