import { getCameraSnapshot } from "@panel/core/printer/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { haFailure, notFound } from "@/lib/ha-http";
import { withModule } from "@/lib/session";

export function GET(request: Request) {
  return withModule(request, "printer", "view", async ({ access }) => {
    try {
      const image = await getCameraSnapshot(getDb(), access.ownerId);
      if (!image) return notFound();
      return new NextResponse(Buffer.from(image.bytes), {
        headers: { "content-type": image.contentType, "cache-control": "no-store" },
      });
    } catch (error) {
      return haFailure(error);
    }
  });
}
