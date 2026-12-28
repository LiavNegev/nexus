"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import type { SaveState } from "./use-saved";

const SAVED_FOR_MS = 2_000;

/**
 * Floats above the bottom bar, so it is seen next to whatever was changed on a long page. "Saved"
 * goes away by itself, an error stays until the next save. Always in the page, for screen readers.
 */
export function SaveStatus({ status }: { status: SaveState }) {
  const t = useTranslations("settings");
  const [hidden, setHidden] = useState<SaveState | null>(null);
  useEffect(() => {
    if (status.kind !== "saved") return;
    const id = window.setTimeout(() => setHidden(status), SAVED_FOR_MS);
    return () => window.clearTimeout(id);
  }, [status]);
  const shown = hidden !== status && (status.kind === "saved" || status.kind === "error");
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-20 flex justify-center px-4 pb-[env(safe-area-inset-bottom)] desk:bottom-6">
      {shown && (
        <p className={cn("rounded-2xl border border-border px-4 py-2 text-sm shadow-lg", status.kind === "error" ? "bg-danger-soft text-danger" : "bg-surface text-text")}>
          {status.kind === "error" ? t("saveFailed") : t("saved")}
        </p>
      )}
    </div>
  );
}
