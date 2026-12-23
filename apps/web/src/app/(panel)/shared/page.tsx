import { getSharingOverview } from "@panel/core/sharing";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { requireUser } from "@/lib/session";
import { SharedArea } from "./shared-area";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("shared"))("title") };
}

/** The Shared area: what others shared with me, and what I shared (ADR-022). */
async function SharedPage() {
  const user = await requireUser();
  return <SharedArea initial={await getSharingOverview(getDb(), user.id)} />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(SharedPage, <Skeleton />);
