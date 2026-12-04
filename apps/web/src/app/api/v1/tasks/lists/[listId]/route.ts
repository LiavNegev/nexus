import { canItem } from "@panel/core/authz";
import { deleteTaskList, renameTaskList } from "@panel/core/tasks-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { notFoundResponse } from "@/lib/http";
import { invalidBody, listTitleSchema, parseId, tasksErrorResponse } from "@/lib/tasks-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ listId: string }> };

export function PATCH(request: Request, { params }: Context) {
  return withModule(request, "tasks", "edit", async ({ access }) => {
    const listId = parseId((await params).listId);
    const body = listTitleSchema.safeParse(await request.json().catch(() => undefined));
    if (!listId.success || !body.success) return invalidBody();
    if (!canItem(access, listId.data, "edit")) return notFoundResponse();
    try {
      return NextResponse.json(await renameTaskList(getDb(), access.ownerId, listId.data, body.data.title));
    } catch (error) {
      return tasksErrorResponse(error);
    }
  });
}

export function DELETE(request: Request, { params }: Context) {
  return withModule(request, "tasks", "edit", async ({ access }) => {
    const listId = parseId((await params).listId);
    if (!listId.success) return invalidBody();
    if (!canItem(access, listId.data, "edit")) return notFoundResponse();
    try {
      await deleteTaskList(getDb(), access.ownerId, listId.data);
      return new Response(null, { status: 204 });
    } catch (error) {
      return tasksErrorResponse(error);
    }
  });
}
