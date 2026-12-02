import "server-only";
import { HaError } from "@panel/core/home-assistant/client";
import { NextResponse } from "next/server";

export const badRequest = (error = "invalid_body") => NextResponse.json({ error }, { status: 400 });
export const notFound = (error = "not_found") => NextResponse.json({ error }, { status: 404 });

/** Maps a Home Assistant failure to the contract's 502 (never includes details or tokens). */
export function haFailure(error: unknown): Response {
  if (error instanceof HaError) {
    const code = error.code === "ha_unauthorized" ? "ha_unauthorized" : error.code === "ha_rejected" || error.code === "ha_not_found" ? "ha_rejected" : "ha_unreachable";
    return NextResponse.json({ error: code }, { status: 502 });
  }
  throw error;
}
