import { resolveAccess } from "@panel/core/authz";
import { getPrinterStatus } from "@panel/core/printer/store";
import { getDb } from "@panel/db";
import { HaError } from "@panel/core/home-assistant/client";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { PrinterApp } from "./printer-app";

export const metadata: Metadata = { title: "3D printer" };

export default async function PrinterPage({ searchParams }: { searchParams: Promise<{ instance?: string | string[] }> }) {
  const user = await requireUser();
  const raw = (await searchParams).instance;
  const instance = typeof raw === "string" && raw ? raw : null;
  const access = await resolveAccess(getDb(), user.id, "printer", instance, "view");
  if (!access) notFound();
  // Only whether it is set up matters here; live values are polled by the client.
  const initial = await getPrinterStatus(getDb(), access.ownerId).catch((error: unknown) => {
    if (error instanceof HaError) return null;
    throw error;
  });
  return <PrinterApp instance={instance} access={access.access} initial={initial} />;
}
