"use client";

import type { ShoppingData } from "@panel/core/shopping-store";
import { CloudOff, Store, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { ShareButton } from "@/components/share-button";
import { SharedBanner } from "@/components/shared-banner";
import { Button } from "@/components/ui";
import { useRemembered, useRememberedFlag } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { isOwner, type InstanceView } from "@/lib/instance";
import { CatalogView } from "./catalog-view";
import { ListView } from "./list-view";
import { SectionsView } from "./sections-view";
import { useShopping } from "./use-shopping";

type Tab = "list" | "catalog" | "sections";
const TABS: Tab[] = ["list", "catalog", "sections"];
// Section editing is a change to the owner's list: view-only guests do not get that tab.
const READ_ONLY_TABS: Tab[] = ["list", "catalog"];

/** Keeps the phone screen on while walking the store, where the browser supports it. */
function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        lock = await navigator.wakeLock.request("screen");
        if (cancelled) void lock.release();
      } catch {
        // Refused (battery saver, tab in background): the mode still works.
      }
    };
    const onVisible = () => {
      if (!document.hidden) void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [active]);
}

export function ShoppingApp({ initial, view }: { initial: ShoppingData; view: InstanceView }) {
  const t = useTranslations("shopping");
  const tModule = useTranslations("modules.shopping");
  const shopping = useShopping(initial, view);
  // Per list: your own and each one shared with you keep their own tab and store mode.
  const list = view.instanceId ?? "own";
  const [tab, setTab] = useRemembered<Tab>(`shopping.tab.${list}`, "list", shopping.readOnly ? READ_ONLY_TABS : TABS);
  const [storeMode, setStoreMode] = useRememberedFlag(`shopping.store.${list}`, false);
  useWakeLock(storeMode);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="type-page-title">{storeMode ? t("storeMode") : tModule("name")}</h1>
        <div className="flex flex-wrap gap-2">
          {isOwner(view) && <ShareButton module="shopping" />}
          <Button variant={storeMode ? "outline" : "primary"} onClick={() => setStoreMode(!storeMode)}>
            {storeMode ? <X aria-hidden className="size-4" /> : <Store aria-hidden className="size-4" />}
            {storeMode ? t("exitStoreMode") : t("storeMode")}
          </Button>
        </div>
      </div>

      <SharedBanner view={view} />

      {shopping.pendingCount > 0 && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-warning-soft px-4 py-2.5 text-sm font-medium text-warning">
          <CloudOff aria-hidden className="size-4 shrink-0" />
          {t("pendingSync", { count: shopping.pendingCount })}
        </p>
      )}

      {!storeMode && (
        <div className="flex self-start rounded-full border border-border bg-surface p-0.5" role="tablist">
          {(shopping.readOnly ? READ_ONLY_TABS : TABS).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={cn(
                "cursor-pointer glow rounded-full px-4 py-1.5 text-sm font-medium transition",
                tab === value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text",
              )}
            >
              {t(`tabs.${value}`)}
            </button>
          ))}
        </div>
      )}

      {storeMode || tab === "list" ? (
        <ListView shopping={shopping} storeMode={storeMode} />
      ) : tab === "catalog" ? (
        <CatalogView shopping={shopping} />
      ) : (
        <SectionsView shopping={shopping} />
      )}
    </div>
  );
}
