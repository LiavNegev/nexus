import { canItem } from "@panel/core/authz";
import { deleteTask, updateTask } from "@panel/core/tasks-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { notFoundResponse } from "@/lib/http";
import { invalidBody, parseId, taskPatchSchema, tasksErrorResponse } from "@/lib/tasks-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ listId: string; taskId: string }> };

export function PATCH(request: Request, { params }: Context) {
  return withModule(request, "tasks", "edit", async ({ access }) => {
    const ids = await params;
    const listId = parseId(ids.listId);
    const taskId = parseId(ids.taskId);
    const body = taskPatchSchema.safeParse(await request.json().catch(() => undefined));
    if (!listId.success || !taskId.success || !body.success) return invalidBody();
    if (!canItem(access, listId.data, "edit") || (body.data.moveToListId && !canItem(access, body.data.moveToListId, "edit"))) return notFoundResponse();
    try {
      return NextResponse.json(await updateTask(getDb(), access.ownerId, listId.data, taskId.data, body.data));
    } catch (error) {
      return tasksErrorResponse(error);
    }
  });
}

export function DELETE(request: Request, { params }: Context) {
  return withModule(request, "tasks", "edit", async ({ access }) => {
    const ids = await params;
    const listId = parseId(ids.listId);
    const taskId = parseId(ids.taskId);
    if (!listId.success || !taskId.success) return invalidBody();
    if (!canItem(access, listId.data, "edit")) return notFoundResponse();
    try {
      await deleteTask(getDb(), access.ownerId, listId.data, taskId.data);
      return new Response(null, { status: 204 });
    } catch (error) {
      return tasksErrorResponse(error);
    }
  });
}
