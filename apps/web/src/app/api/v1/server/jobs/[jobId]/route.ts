import { z } from "zod";
import { jsonError, notFoundResponse } from "@/lib/http";
import { askHost } from "@/lib/server-host";
import { withServerAdmin } from "@/lib/session";

const querySchema = z.object({ after: z.string().regex(/^\d{1,15}$/).optional() });

/** One job with its log from byte `after` on. Polled every second or two while it runs. */
export function GET(request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  return withServerAdmin(async () => {
    const id = z.uuid().safeParse((await params).jobId);
    if (!id.success) return notFoundResponse();
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return jsonError("invalid_query", 400);
    return askHost("GET", ["jobs", id.data.toLowerCase()], { query: query.data.after ? { after: query.data.after } : undefined });
  });
}
