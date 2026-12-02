import { getJob } from "@panel/core/apps/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { appsError } from "@/lib/apps-api";
import { withAdmin } from "@/lib/session";

type Context = { params: Promise<{ jobId: string }> };

/** One job with its live log, polled by the store while it runs. */
export function GET(_request: Request, { params }: Context) {
  return withAdmin(async () => {
    const id = z.uuid().safeParse((await params).jobId);
    if (!id.success) return appsError("invalid_id");
    const job = await getJob(getDb(), id.data);
    return job ? NextResponse.json(job) : appsError("not_found", 404);
  });
}
