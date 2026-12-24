package io.github.liavnegev.nexus.m2

import io.github.liavnegev.nexus.data.repo.BaseFood
import io.github.liavnegev.nexus.data.repo.Bilingual
import io.github.liavnegev.nexus.data.repo.DayTotal
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.data.repo.Serving
import io.github.liavnegev.nexus.ui.modules.nutrition.*
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class NutritionLogicTest {
    @Test fun scalePerHundredAndPerUnit() {
        val s = scaleNutrients(Nutrients(165.0, 31.0, 0.0, 3.6), "g", 150.0)
        assertEquals(248.0, s.calories) // 247.5 rounds up
        assertEquals(46.5, s.protein)
        assertEquals(5.4, s.fat)
        assertEquals(144.0, scaleNutrients(Nutrients(72.0, 6.3, 0.4, 4.8), "unit", 2.0).calories)
    }

    @Test fun macroSplitAddsToHundred() {
        val s = macroSplit(30.0, 50.0, 10.0)!!
        assertEquals(100, s.protein + s.carbs + s.fat)
        assertNull(macroSplit(0.0, 0.0, 0.0))
        assertEquals(1000, caloriesFromMacros(100.0, 100.0, 22.2))
    }

    @Test fun searchFoldsHebrewPointsAndCase() {
        assertEquals("cottage cheese", normalizeFoodName("  Cottage-Cheese! "))
        assertEquals("קוטג", normalizeFoodName("קוטג'"))
    }

    @Test fun builtinListIsComplete() {
        assertTrue(BUILTIN_FOODS.size >= 50)
        val egg = assertNotNull(builtinFood("egg"))
        assertEquals("unit", egg.unit)
        assertEquals("egg", egg.unitLabel("en"))
        assertEquals("ביצה", egg.name("he"))
        assertEquals(BUILTIN_FOODS.size, BUILTIN_FOODS.map { it.key }.toSet().size)
        assertTrue(BUILTIN_FOODS.all { plausiblePer(it.unit, it.per) })
    }

    @Test fun weeklyTotalsAverageLoggedDays() {
        val days = (1..14).map { DayTotal("2026-11-" + it.toString().padStart(2, '0'), if (it % 2 == 0) 1 else 0, if (it % 2 == 0) 2000.0 else 0.0) }
        val w = weeklyTotals(days, null)
        assertEquals(2, w.size)
        assertEquals("2026-11-01", w[0].day)
        assertEquals(2000.0, w[1].calories)
        // The day in progress is skipped when others exist, kept when alone.
        val d = listOf(DayTotal("2026-11-01", 1, 1000.0), DayTotal("2026-11-02", 1, 3000.0))
        assertEquals(1000.0, weeklyTotals(d, "2026-11-02")[0].calories)
        assertEquals(3000.0, weeklyTotals(listOf(d[1]), "2026-11-02")[0].calories)
    }

    @Test fun numbersAndPresets() {
        assertEquals("3.5", displayNumber(3.5))
        assertEquals("120", displayNumber(120.4))
        assertEquals("1,250", displayNumber(1250.0))
        assertEquals("150", plainNumber(150.0))
        assertEquals("1.5", plainNumber(1.5))
        assertEquals(listOf(50.0, 100.0, 125.0, 150.0, 200.0), amountPresets(UnitOption("g"), 125.0))
        assertEquals(listOf(0.5, 1.0, 1.5, 2.0, 3.0), amountPresets(UnitOption("slice"), 1.0))
        assertFalse(plausiblePer("g", Nutrients(1000.0, 0.0, 0.0, 0.0)))
        assertTrue(plausiblePer("unit", Nutrients(285.0, 12.0, 36.0, 10.0)))
    }

    // Mirrors packages/core/src/nutrition-servings.test.ts. Bread: 250 kcal per 100 g, one slice weighs 30 g.
    private val bread = BaseFood(
        id = "11111111-1111-4111-8111-111111111111", nameHe = "לחם מלא", nameEn = "Whole wheat bread",
        per100 = Nutrients(250.0, 9.0, 48.0, 3.0),
        servings = listOf(Serving("slice", "פרוסה", "slice", 30.0), Serving("thick", "פרוסה עבה", "thick slice", 45.0)),
    )
    private val lentils = BaseFood(id = "22222222-2222-4222-8222-222222222222", nameHe = "עדשים", nameEn = "Lentils", per100 = Nutrients(116.0, 9.0, 20.0, 0.4))
    private fun close(expected: Double, actual: Double) = assertTrue(kotlin.math.abs(expected - actual) < 1e-9, "expected $expected, got $actual")

    @Test fun servingIsAUnitScaledToItsWeight() {
        val log = baseFoodLog(bread, "serving", 2.0, "slice")!!
        assertEquals("unit", log.unit)
        assertEquals(2.0, log.amount)
        assertEquals("slice", log.serving?.key)
        close(60.0, log.grams)
        close(75.0, log.per.calories)
        close(2.7, log.per.protein)
        close(150.0, log.per.calories * log.amount)
    }

    @Test fun weightIsStoredInGramsAndAddsUpTheSame() {
        val log = baseFoodLog(bread, "weight", 60.0, null)!!
        assertEquals("g", log.unit)
        assertNull(log.serving)
        assertEquals(bread.per100, log.per)
        assertEquals(scaleNutrients(log.per, log.unit, log.amount), scaleNutrients(baseFoodLog(bread, "serving", 2.0, "slice")!!.let { it.per }, "unit", 2.0))
        assertEquals(150.0, scaleNutrients(log.per, log.unit, log.amount).calories)
    }

    @Test fun decimalServings() {
        val log = baseFoodLog(bread, "serving", 1.5, "thick")!!
        close(67.5, log.grams)
        assertEquals(Nutrients(169.0, 6.1, 32.4, 2.0), scaleNutrients(log.per, log.unit, log.amount))
    }

    @Test fun refusesUnknownServingsAndNonPositiveAmounts() {
        assertNull(baseFoodLog(bread, "serving", 1.0, "cup"))
        assertNull(baseFoodLog(bread, "serving", 1.0, null))
        assertNull(baseFoodLog(lentils, "serving", 1.0, "slice"))
        assertNull(baseFoodLog(bread, "weight", 0.0, null))
        assertNull(baseFoodLog(bread, "serving", -1.0, "slice"))
    }

    @Test fun foodWithoutServingsIsWeighed() {
        assertEquals("weight", defaultLogMode(lentils))
        assertEquals("serving", defaultLogMode(bread))
        assertEquals(174.0, baseFoodLog(lentils, "weight", 150.0, null)!!.let { scaleNutrients(it.per, it.unit, it.amount) }.calories)
        assertEquals("serving", modeOfUnit("unit"))
        assertEquals("weight", modeOfUnit("g"))
        assertTrue(unitFitsMode("unit", "serving"))
        assertFalse(unitFitsMode("unit", "weight"))
    }

    @Test fun localizedFallsBackToTheOtherLanguage() {
        assertEquals("אורז", localized("אורז", "Rice", "he"))
        assertEquals("Rice", localized("אורז", "Rice", "en"))
        assertEquals("אורז", localized("אורז", "", "en"))
        assertEquals("Rice", localized(null, "Rice", "he"))
        assertEquals("Rice", localizedOr("אורז", Bilingual("אורז", "Rice"), "en"))
        assertEquals("stored", localizedOr("stored", null, "en"))
    }
}
