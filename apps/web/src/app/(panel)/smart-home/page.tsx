import { getConnection } from "@panel/core/home-assistant/store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ShareButton } from "@/components/share-button";
import { SharedBanner } from "@/components/shared-banner";
import { requireModulePage } from "@/lib/module-page";
import { SmartHomeApp } from "./smart-home-app";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.smartHome.name") };
}

async function SmartHomePage({ searchParams }: { searchParams: Promise<{ instance?: string | string[] }> }) {
  const raw = (await searchParams).instance;
  const instance = typeof raw === "string" && raw ? raw : null;
  // ?instance=<id> opens one shared with this user; no access is a 404, like the API.
  const { access, view } = await requireModulePage("smartHome", instance ?? undefined);
  const connection = await getConnection(getDb(), access.ownerId);
  return (
    <div className="flex flex-col gap-3">
      {access.access === "owner" && (
        <div className="flex justify-end">
          <ShareButton module="smartHome" />
        </div>
      )}
      <SharedBanner view={view} />
      <SmartHomeApp instance={instance} access={access.access} initialConnection={connection} />
    </div>
  );
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(SmartHomePage, <Skeleton />);
