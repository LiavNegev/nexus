import { getPrinterStatus } from "@panel/core/printer/store";
import { getDb } from "@panel/db";
import { HaError } from "@panel/core/home-assistant/client";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SharedBanner } from "@/components/shared-banner";
import { requireModulePage } from "@/lib/module-page";
import { PrinterApp } from "./printer-app";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.printer.name") };
}

async function PrinterPage({ searchParams }: { searchParams: Promise<{ instance?: string | string[] }> }) {
  const raw = (await searchParams).instance;
  const instance = typeof raw === "string" && raw ? raw : null;
  // ?instance=<id> opens one shared with this user; no access is a 404, like the API.
  const { access, view } = await requireModulePage("printer", instance ?? undefined);
  // Only whether it is set up matters here; live values are polled by the client.
  const initial = await getPrinterStatus(getDb(), access.ownerId).catch((error: unknown) => {
    if (error instanceof HaError) return null;
    throw error;
  });
  return (
    <div className="flex flex-col gap-3">
      <SharedBanner view={view} />
      <PrinterApp instance={instance} access={access.access} initial={initial} />
    </div>
  );
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(PrinterPage, <Skeleton />);
