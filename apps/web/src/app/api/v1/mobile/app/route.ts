import { publicRelease, readLatestRelease } from "@panel/core/mobile-release";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";

/** Public by contract: the newest app this server offers (ADR-025). Nothing secret, nothing per user. */
export async function GET() {
  const release = await readLatestRelease();
  if (!release) return jsonError("not_found", 404);
  return NextResponse.json(publicRelease(release), { headers: { "Cache-Control": "no-store" } });
}
