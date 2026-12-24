import { deleteEntry, updateEntry } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { z } from "zod";
import { badRequest, dayParam, dayResponse, entryPatchSchema, parseBody } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

const id = z.uuid();

/** Changes an entry's amount, meal or day. Answers with the day the screen shows (?day=). */
export function PATCH(request: Request, { params }: Context) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const entryId = id.safeParse((await params).id);
    const day = dayParam(request);
    if (!entryId.success || !day) return badRequest("invalid_request");
    const body = await parseBody(request, entryPatchSchema);
    if (body instanceof Response) return body;
    const result = await updateEntry(getDb(), access.ownerId, entryId.data, body);
    if (result !== "ok") return badRequest(result, result === "not_found" ? 404 : 400);
    return dayResponse(access.ownerId, day);
  });
}

export function DELETE(request: Request, { params }: Context) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const entryId = id.safeParse((await params).id);
    const day = dayParam(request);
    if (!entryId.success || !day) return badRequest("invalid_request");
    if (!(await deleteEntry(getDb(), access.ownerId, entryId.data))) return badRequest("not_found", 404);
    return dayResponse(access.ownerId, day);
  });
}
