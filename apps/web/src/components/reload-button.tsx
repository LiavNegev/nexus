"use client";

import { RotateCw } from "lucide-react";
import { Button } from "./ui";

/**
 * Reloads the whole document. Used when a page has been loading for too long: a stuck request
 * is not something a soft refresh can cancel, so a fresh load is the honest retry.
 */
export function ReloadButton({ label }: { label: string }) {
  return (
    <Button type="button" variant="outline" className="h-9 px-3 text-sm" onClick={() => window.location.reload()}>
      <RotateCw aria-hidden className="size-4" />
      {label}
    </Button>
  );
}
