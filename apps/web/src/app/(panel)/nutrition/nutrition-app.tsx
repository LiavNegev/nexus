"use client";

import type { NutritionDay } from "@panel/core/nutrition-store";
import { Target } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ShareButton } from "@/components/share-button";
import { SharedBanner } from "@/components/shared-banner";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { isOwner, type InstanceView } from "@/lib/instance";
import { DayView } from "./day-view";
import { FoodsView } from "./foods-view";
import { GoalsDialog } from "./goals-dialog";
import { StatsView } from "./stats-view";
import { useNutrition } from "./use-nutrition";

type Tab = "day" | "history" | "foods";
const TABS: Tab[] = ["day", "history", "foods"];

export function NutritionApp({ initial, view }: { initial: NutritionDay; view: InstanceView }) {
  const t = useTranslations("nutrition");
  const tModule = useTranslations("modules.nutrition");
  const nutrition = useNutrition(initial, view);
  const [tab, setTab] = useState<Tab>("day");
  const [goalsOpen, setGoalsOpen] = useState(false);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{tModule("name")}</h1>
        <div className="flex flex-wrap gap-2">
          {isOwner(view) && <ShareButton module="nutrition" />}
          {!nutrition.readOnly && (
            <Button variant="outline" onClick={() => setGoalsOpen(true)}>
              <Target aria-hidden className="size-4" />
              {t("goals.title")}
            </Button>
          )}
        </div>
      </div>

      <SharedBanner view={view} />

      <div className="flex self-start rounded-full border border-border bg-surface p-0.5" role="tablist">
        {TABS.map((value) => (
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

      {tab === "day" && <DayView nutrition={nutrition} onSetGoals={() => setGoalsOpen(true)} />}
      {tab === "history" && <StatsView today={nutrition.today} instanceId={nutrition.instanceId} />}
      {tab === "foods" && <FoodsView nutrition={nutrition} />}

      {goalsOpen && <GoalsDialog nutrition={nutrition} onClose={() => setGoalsOpen(false)} />}
    </div>
  );
}
