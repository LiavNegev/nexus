"use client";

import { displayEventTitle } from "@panel/core/calendar-display";
import { useTranslations } from "next-intl";
import { useCallback } from "react";

/** Event titles as the UI shows them: Google's mixed-language birthday titles rewritten in the UI language. */
export function useEventTitle(): (title: string) => string {
  const t = useTranslations("calendar");
  return useCallback(
    (title: string) => displayEventTitle(title, (name, hebrewName) => t(hebrewName ? "birthdayLeading" : "birthdayOf", { name })),
    [t],
  );
}
