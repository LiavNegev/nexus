import type { Database } from "@panel/db";
import { HaError } from "../home-assistant/client";
import type { PrinterStatus } from "../printer/bambu";
import { getPrinterStatus } from "../printer/store";
import { emptyBrief, REFRESH_SECONDS, type Brief, type BriefContext } from "./types";

/** Maps the printer store's status onto a brief. Pure, so every state is unit-tested. */
export function printerBriefFrom(status: PrinterStatus, href: string): Brief {
  if (!status.configured) return emptyBrief("printer", href, { status: "not_configured", reason: "not_connected" });
  const remainingS = status.remainingMinutes === null ? null : status.remainingMinutes * 60;
  const progressPct = status.progress === null ? null : Math.round(status.progress);
  const active = status.state === "printing" || status.state === "preparing" || status.state === "paused";
  const detail = { state: status.state, jobName: active ? status.jobName : null, progressPct: active ? progressPct : null, remainingS: active ? remainingS : null };
  const printing = status.state === "printing";
  const base = {
    detail,
    updatedAt: status.updatedAt,
    // Faster while a job runs, so the percentage keeps up.
    refreshSeconds: printing ? 15 : REFRESH_SECONDS.printer,
    figures: active
      ? [
          { key: "progress", value: progressPct, unit: "percent" as const, max: 100 },
          { key: "remaining", value: remainingS, unit: "duration_s" as const },
        ]
      : [],
    items: active && status.jobName ? [{ text: status.jobName, meta: null, tone: null }] : [],
  };
  switch (status.state) {
    case "failed":
      return emptyBrief("printer", href, { ...base, status: "error", reason: "print_failed" });
    case "offline":
      return emptyBrief("printer", href, { ...base, status: "warning", reason: "offline" });
    case "unknown":
      return emptyBrief("printer", href, { ...base, status: "warning", reason: "unavailable" });
    default:
      return emptyBrief("printer", href, base);
  }
}

export async function printerBrief(db: Database, ctx: BriefContext, href: string): Promise<Brief> {
  try {
    return printerBriefFrom(await getPrinterStatus(db, ctx.ownerId), href);
  } catch (error) {
    // Home Assistant not answering is not a 500: the card shows it as unavailable.
    if (error instanceof HaError) return emptyBrief("printer", href, { status: "error", reason: "unavailable" });
    throw error;
  }
}
