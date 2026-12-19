package io.github.liavnegev.nexus.m2

import io.github.liavnegev.nexus.data.repo.DayTotals
import io.github.liavnegev.nexus.data.repo.MonthTotals
import io.github.liavnegev.nexus.ui.modules.finance.*
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class FinanceLogicTest {
    @Test fun moneyEnglishAndHebrew() {
        assertEquals("₪1,234.50", formatMoney("en", 1234.5))
        assertEquals("1,234.50 ₪", formatMoney("he", 1234.5))
        assertEquals("-₪49,000", formatMoney("en", -49000.0, whole = true))
        assertEquals("+2,700 ₪", formatMoney("he", 2700.0, whole = true, signed = true))
        assertEquals("0.00 ₪", formatMoney("he", 0.0, signed = true))
        assertEquals("$12.30", formatMoney("en", 12.3, "USD"))
        assertEquals("CAD 5.00", formatMoney("en", 5.0, "CAD"))
    }

    @Test fun maskKeepsLastFour() {
        assertEquals("•••• 1234", maskNumber("00991234"))
        assertEquals("123", maskNumber("123"))
    }

    @Test fun monthMath() {
        assertEquals("2027-01", addMonths("2026-11", 2))
        assertEquals("2025-12", addMonths("2026-02", -2))
        val months = listOf(MonthTotals("2026-09", 10.0, 5.0), MonthTotals("2026-11", 20.0, 8.0))
        val r = monthsInRange(months, "2026-11", 6)
        assertEquals(listOf("2026-09", "2026-10", "2026-11"), r.map { it.month })
        assertEquals(0.0, r[1].income)
        assertTrue(monthsInRange(emptyList(), "2026-11", 3).isEmpty())
    }

    @Test fun summaryAveragesSkipCurrentAndPartialFirst() {
        val months = listOf(MonthTotals("2026-09", 100.0, 50.0), MonthTotals("2026-10", 200.0, 100.0), MonthTotals("2026-11", 10.0, 10.0))
        val s = summarize(months, "2026-11", "2026-09")
        assertEquals(310.0, s.income)
        assertEquals(160.0, s.expenses)
        assertEquals(150.0, s.net)
        assertEquals(200.0, s.averageIncome)
        assertNull(summarize(listOf(MonthTotals("2026-11", 1.0, 1.0)), "2026-11", null).averageExpenses)
        assertEquals("2026-09", partialFirstMonth(months, "2026-11"))
        assertNull(partialFirstMonth(listOf(MonthTotals("2025-01", 1.0, 1.0)), "2026-11"))
        assertEquals(3, monthsSinceFirst(months, "2026-11"))
    }

    @Test fun runningTotalsAccumulate() {
        val days = listOf(DayTotals("2026-11-02", 100.0, 0.0), DayTotals("2026-11-03", 0.0, 30.5))
        val r = runningTotals(days, "2026-11-04")
        assertEquals(4, r.size)
        assertEquals(0.0, r[0].income)
        assertEquals(100.0, r[1].income)
        assertEquals(30.5, r[3].expenses)
        assertEquals(100.0, r[3].income)
    }

    @Test fun evenlySpacedKeepsEndsAndRealPoints() {
        val pts = (0..99).toList()
        val r = evenlySpaced(pts, 32)
        assertEquals(0, r.first())
        assertEquals(99, r.last())
        assertTrue(r.size <= 33)
        assertEquals(r.sorted(), r)
        assertEquals(listOf(1, 2, 3), evenlySpaced(listOf(1, 2, 3)))
    }

    @Test fun niceAxes() {
        assertEquals(5.0, niceMax(3.2))
        assertEquals(2000.0, niceMax(1200.0))
        assertEquals(1.0, niceMax(0.0))
        val a = fitAxis(100.0, 340.0)
        assertTrue(a.min <= 100.0 && a.max >= 340.0)
        assertEquals(a.min, a.ticks.first())
        assertEquals(a.max, a.ticks.last())
        val flat = fitAxis(50.0, 50.0)
        assertTrue(flat.min < 50.0 && flat.max > 50.0)
        assertEquals(listOf(0.0, 25.0, 50.0, 75.0, 100.0), zeroAxis(100.0).ticks)
    }

    @Test fun monotoneTangentsNeverOvershoot() {
        val t = monotoneTangents(doubleArrayOf(0.0, 1.0, 2.0, 3.0), doubleArrayOf(0.0, 10.0, 10.0, 0.0))
        assertTrue(kotlin.math.abs(t[1]) == 0.0) // a plateau has a flat tangent
        assertTrue(kotlin.math.abs(t[2]) == 0.0)
        assertTrue(t[0] >= 0.0)
    }

    @Test fun dayHelpers() {
        assertEquals("2026-12-01", addDays("2026-11-30", 1))
        assertEquals(1.0, dayNumber("2026-11-19") - dayNumber("2026-11-18"))
    }
}
