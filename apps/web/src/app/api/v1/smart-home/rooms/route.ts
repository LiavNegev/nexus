import { getRooms } from "@panel/core/home-assistant/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { haFailure } from "@/lib/ha-http";
import { withModule } from "@/lib/session";

export function GET(request: Request) {
  return withModule(request, "smartHome", "view", async ({ access }) => {
    try {
      return NextResponse.json({ rooms: await getRooms(getDb(), access.ownerId, access.access) });
    } catch (error) {
      return haFailure(error);
    }
  });
}
