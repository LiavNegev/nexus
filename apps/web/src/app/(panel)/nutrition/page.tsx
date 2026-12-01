import { getNutritionDay } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { today } from "@/lib/nutrition-api";
import { requireUser } from "@/lib/session";
import { NutritionApp } from "./nutrition-app";

export const metadata: Metadata = { title: "Nutrition" };

export default async function NutritionPage() {
  const user = await requireUser();
  const day = today();
  return <NutritionApp initial={await getNutritionDay(getDb(), user.id, day, day)} />;
}
