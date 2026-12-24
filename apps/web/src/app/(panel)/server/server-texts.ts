"use client";

import { useTranslations } from "next-intl";
import type { StartError } from "./use-server-control";

/** The codes of the API in plain words; an unknown code still says something. */
export function useServerTexts() {
  const tError = useTranslations("server.control.errors");
  const tBlocked = useTranslations("server.control.blocked");
  const blocked = (reason: string | null | undefined) => (reason && tBlocked.has(reason) ? tBlocked(reason) : tBlocked("other"));
  const code = (error: string) => (tError.has(error) ? tError(error) : tError("failed"));
  const start = (error: StartError) => (error.error === "blocked" ? blocked(error.reason) : code(error.error));
  return { blocked, code, start };
}
