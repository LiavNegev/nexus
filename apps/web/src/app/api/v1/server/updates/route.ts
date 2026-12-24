import { callHost, HostUnavailableError, NO_HOST } from "@panel/core/server-host";
import { NextResponse } from "next/server";
import { withServerAdmin } from "@/lib/session";

/** What can be updated. Always 200: without the host service the page says so instead of failing. */
export function GET() {
  return withServerAdmin(async () => {
    try {
      const { status, body } = await callHost("GET", ["updates"], { timeoutMs: 15_000 });
      if (status === 200) return NextResponse.json(body);
      console.error(`[server] the host service answered ${status} for the list of updates`);
    } catch (error) {
      if (!(error instanceof HostUnavailableError)) throw error;
    }
    return NextResponse.json(NO_HOST);
  });
}
