import { getPrinterStatus } from "@panel/core/printer/store";
import { getDb } from "@panel/db";
import { HaError } from "@panel/core/home-assistant/client";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ShareButton } from "@/components/share-button";
import { SharedBanner } from "@/components/shared-banner";
import { requireModulePage } from "@/lib/module-page";
import { PrinterApp } from "./printer-app";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.printer.name") };
}

export default async function PrinterPage({ searchParams }: { searchParams: Promise<{ instance?: string | string[] }> }) {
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
      {access.access === "owner" && (
        <div className="flex justify-end">
          <ShareButton module="printer" />
        </div>
      )}
      <SharedBanner view={view} />
      <PrinterApp instance={instance} access={access.access} initial={initial} />
    </div>
  );
}
