import { describe, expect, it } from "vitest";
import { addDays, buildStats, scaleExact, streakFrom, dayRange, isDay, macroSplit, matchScore, perBasis, scaleNutrients, sumNutrients, todayIn, weeklyTotals, type DayTotal } from "./nutrition";
import { BUILTIN_FOODS, getBuiltinFood } from "./nutrition-foods";

const day = (date: string, calories: number, entries = 1): DayTotal => ({ day: date, entries, calories, protein: calories / 20, carbs: calories / 10, fat: calories / 40 });

describe("scaling", () => {
  it("counts grams per 100 and units per one", () => {
    expect(scaleNutrients({ calories: 165, protein: 31, carbs: 0, fat: 3.6 }, "g", 150)).toEqual({ calories: 248, protein: 46.5, carbs: 0, fat: 5.4 });
    expect(scaleNutrients({ calories: 72, protein: 6.3, carbs: 0.4, fat: 4.8 }, "unit", 2)).toEqual({ calories: 144, protein: 12.6, carbs: 0.8, fat: 9.6 });
  });

  it("keeps exact totals, so editing an amount later is not skewed by rounding", () => {
    const cucumber = { calories: 15, protein: 0.7, carbs: 3.6, fat: 0.1 };
    const logged = scaleExact(cucumber, "g", 10);
    const edited = scaleExact(perBasis(logged, "g", 10), "g", 300);
    expect(edited.calories).toBeCloseTo(45);
    expect(edited.fat).toBeCloseTo(0.3);
  });

  it("goes back from a logged total to the values per basis", () => {
    expect(perBasis({ calories: 247.5, protein: 46.5, carbs: 0, fat: 5.4 }, "g", 150)).toMatchObject({ calories: 165, protein: 31, carbs: 0 });
    expect(perBasis({ calories: 10, protein: 1, carbs: 1, fat: 1 }, "g", 0)).toEqual({ calories: 0, protein: 0, carbs: 0, fat: 0 });
  });

  it("sums and splits macros by their calories", () => {
    expect(sumNutrients([{ calories: 100.4, protein: 1.04, carbs: 2, fat: 3 }, { calories: 50.4, protein: 1, carbs: 0, fat: 0 }])).toEqual({ calories: 151, protein: 2, carbs: 2, fat: 3 });
    // 100 g protein = 400 kcal, 100 g carbs = 400, 44.4 g fat = 400.
    expect(macroSplit({ protein: 100, carbs: 100, fat: 44.44 })).toEqual({ protein: 33, carbs: 33, fat: 34 });
    expect(macroSplit({ protein: 0, carbs: 0, fat: 0 })).toBeNull();
  });
});

describe("search", () => {
  it("finds Hebrew names with or without punctuation, best match first", () => {
    expect(matchScore("קוטג' 5%", "קוטג")).toBe(3);
    expect(matchScore("חזה עוף מבושל", "עוף")).toBe(2);
    expect(matchScore("Chicken breast", "BREAST")).toBe(2);
    expect(matchScore("ביצה", "ביצה")).toBe(4);
    expect(matchScore("בננה", "תפוח")).toBe(0);
    // The maqaf separates words.
    expect(matchScore("חלב־סויה", "סויה")).toBe(2);
  });
});

describe("days", () => {
  it("validates and moves dates", () => {
    expect(isDay("2026-11-18")).toBe(true);
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("18/11/2026")).toBe(false);
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(dayRange("2026-01-02", 3)).toEqual(["2025-12-31", "2026-01-01", "2026-01-02"]);
  });

  it("knows today in Israel when UTC is still yesterday", () => {
    expect(todayIn("Asia/Jerusalem", new Date("2026-11-17T23:30:00Z"))).toBe("2026-11-18");
  });
});

describe("buildStats", () => {
  const last = "2026-11-18";

  it("fills empty days and averages only logged ones", () => {
    const stats = buildStats([day("2026-11-17", 2000), day("2026-11-15", 1800)], last, 7, { calories: 2000, protein: null, carbs: null, fat: null });
    expect(stats.days).toHaveLength(7);
    expect(stats.days[0]!.day).toBe("2026-11-12");
    expect(stats.loggedDays).toBe(2);
    expect(stats.average?.calories).toBe(1900);
    // 1800 is exactly 10% under 2000: on goal.
    expect(stats.onGoalDays).toBe(2);
  });

  it("counts the streak from yesterday when today is not logged yet", () => {
    const stats = buildStats([day("2026-11-17", 1), day("2026-11-16", 1), day("2026-11-14", 1)], last, 7, null);
    expect(stats.streak).toBe(2);
    expect(stats.onGoalDays).toBeNull();
    expect(buildStats([day(last, 1), day("2026-11-17", 1)], last, 7, null).streak).toBe(2);
    expect(buildStats([], last, 7, null)).toMatchObject({ loggedDays: 0, average: null, split: null, streak: 0 });
  });

  it("leaves today out of the averages while it is going, unless it is all there is", () => {
    const stats = buildStats([day(last, 300), day("2026-11-17", 2000)], last, 7, { calories: 2000, protein: null, carbs: null, fat: null }, last);
    expect(stats.average?.calories).toBe(2000);
    expect(stats.averagedDays).toBe(1);
    expect(stats.loggedDays).toBe(2);
    expect(stats.onGoalDays).toBe(1);
    expect(buildStats([day(last, 300)], last, 7, null, last).average?.calories).toBe(300);
  });

  it("counts a streak past the range", () => {
    const days = new Set(Array.from({ length: 12 }, (_, i) => addDays(last, -i - 1)));
    expect(streakFrom(days, last)).toBe(12);
    expect(streakFrom(new Set([last]), last)).toBe(1);
    expect(streakFrom(new Set([addDays(last, -2)]), last)).toBe(0);
  });

  it("keeps the newest week whole and leaves the day still going out of it", () => {
    const days = buildStats([day(last, 300), day(addDays(last, -1), 2000), day(addDays(last, -9), 1000)], last, 10, null).days;
    const weeks = weeklyTotals(days, last);
    expect(weeks).toHaveLength(2);
    expect(weeks[1]!.day).toBe(addDays(last, -6));
    expect(weeks[1]!.calories).toBe(2000);
    expect(weeks[0]!.calories).toBe(1000);
  });

  it("folds long ranges into weeks of average logged days", () => {
    const stats = buildStats([day("2026-11-12", 1000), day("2026-11-13", 3000)], last, 14, null);
    const weeks = weeklyTotals(stats.days);
    expect(weeks).toHaveLength(2);
    expect(weeks[1]!.calories).toBe(2000);
    expect(weeks[0]!.calories).toBe(0);
  });
});

describe("built-in foods", () => {
  it("have unique keys and sane values", () => {
    expect(new Set(BUILTIN_FOODS.map((food) => food.key)).size).toBe(BUILTIN_FOODS.length);
    for (const food of BUILTIN_FOODS) {
      expect(food.calories, food.key).toBeGreaterThanOrEqual(0);
      // Calories roughly match the macros (4/4/9), allowing for fibre, alcohol and rounding.
      const fromMacros = food.protein * 4 + food.carbs * 4 + food.fat * 9;
      if (food.key !== "beer" && food.key !== "wine") expect(Math.abs(fromMacros - food.calories), food.key).toBeLessThan(Math.max(25, food.calories * 0.2));
      expect(food.unit === "unit" ? food.unitLabel : true, food.key).toBeTruthy();
    }
    expect(getBuiltinFood("egg")?.unit).toBe("unit");
    expect(getBuiltinFood("nope")).toBeUndefined();
  });
});
