import { callHost, HostUnavailableError } from "@panel/core/server-host";
import { NextResponse } from "next/server";
import { withServerAdmin } from "@/lib/session";

/** The last 20 jobs; empty without the host service. */
export function GET() {
  return withServerAdmin(async () => {
    try {
      const { status, body } = await callHost("GET", ["jobs"]);
      if (status === 200) return NextResponse.json(body);
    } catch (error) {
      if (!(error instanceof HostUnavailableError)) throw error;
    }
    return NextResponse.json({ jobs: [] });
  });
}
