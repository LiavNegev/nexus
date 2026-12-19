package io.github.liavnegev.nexus.m2

import io.github.liavnegev.nexus.data.repo.DayTotal
import io.github.liavnegev.nexus.data.repo.Nutrients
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
        assertEquals(4, matchScore("Egg", "egg"))
        assertEquals(3, matchScore("Egg salad", "egg"))
        assertEquals(2, matchScore("Fried egg", "egg"))
        assertEquals(1, matchScore("Beggar", "egg"))
        assertEquals(0, matchScore("Rice", "egg"))
        assertEquals(1, matchScore("Anything", ""))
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
        assertEquals(listOf(50.0, 100.0, 125.0, 150.0, 200.0), amountPresets("g", 125.0))
        assertEquals(listOf(1.0, 2.0, 3.0), amountPresets("unit", 1.0))
        assertFalse(plausiblePer("g", Nutrients(1000.0, 0.0, 0.0, 0.0)))
        assertTrue(plausiblePer("unit", Nutrients(285.0, 12.0, 36.0, 10.0)))
    }
}
