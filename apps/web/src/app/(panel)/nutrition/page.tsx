import { getNutritionDay } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { requireModulePage } from "@/lib/module-page";
import { today } from "@/lib/nutrition-api";
import { NutritionApp } from "./nutrition-app";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.nutrition.name") };
}

export default async function NutritionPage({ searchParams }: { searchParams: Promise<{ instance?: string }> }) {
  const { access, view } = await requireModulePage("nutrition", (await searchParams).instance);
  const day = today();
  return <NutritionApp initial={await getNutritionDay(getDb(), access.ownerId, day, day)} view={view} />;
}
