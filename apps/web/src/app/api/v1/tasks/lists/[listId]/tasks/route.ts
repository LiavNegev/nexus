import { canItem } from "@panel/core/authz";
import { createTask, listTasks } from "@panel/core/tasks-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { notFoundResponse } from "@/lib/http";
import { invalidBody, parseId, taskInputSchema, tasksErrorResponse } from "@/lib/tasks-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ listId: string }> };

export function GET(request: Request, { params }: Context) {
  return withModule(request, "tasks", "view", async ({ access }) => {
    const listId = parseId((await params).listId);
    const showCompleted = new URL(request.url).searchParams.get("showCompleted");
    if (!listId.success || (showCompleted !== null && showCompleted !== "true" && showCompleted !== "false")) return invalidBody();
    if (!canItem(access, listId.data, "view")) return notFoundResponse();
    try {
      return NextResponse.json({ tasks: await listTasks(getDb(), access.ownerId, listId.data, { showCompleted: showCompleted === "true" }) });
    } catch (error) {
      return tasksErrorResponse(error);
    }
  });
}

export function POST(request: Request, { params }: Context) {
  return withModule(request, "tasks", "edit", async ({ access }) => {
    const listId = parseId((await params).listId);
    const body = taskInputSchema.safeParse(await request.json().catch(() => undefined));
    if (!listId.success || !body.success) return invalidBody();
    if (!canItem(access, listId.data, "edit")) return notFoundResponse();
    try {
      return NextResponse.json(await createTask(getDb(), access.ownerId, listId.data, body.data), { status: 201 });
    } catch (error) {
      return tasksErrorResponse(error);
    }
  });
}
