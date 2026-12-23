package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.api.models.DateFormat
import io.github.liavnegev.nexus.api.models.TimeFormat
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.DisplayFormat.DurationUnit
import io.github.liavnegev.nexus.data.DisplayPrefs
import io.github.liavnegev.nexus.data.isolateLtr
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Instant

class DisplayFormatTest {
    @Test fun clockFollowsTheChosenFormat() {
        assertEquals("07:05", DisplayFormat.clock(7, 5, TimeFormat._24H))
        assertEquals("14:30", DisplayFormat.clock(14, 30, TimeFormat._24H))
        assertEquals(isolateLtr("7:05 AM"), DisplayFormat.clock(7, 5, TimeFormat._12H))
        assertEquals(isolateLtr("2:30 PM"), DisplayFormat.clock(14, 30, TimeFormat._12H))
        assertEquals(isolateLtr("12:00 AM"), DisplayFormat.clock(0, 0, TimeFormat._12H))
        assertEquals(isolateLtr("12:15 PM"), DisplayFormat.clock(12, 15, TimeFormat._12H))
    }

    @Test fun numericDatesMatchTheWebPanel() {
        val d = LocalDate(2026, 12, 4)
        assertEquals("04/12", DisplayFormat.numericDate(d, DateFormat.DMY))
        assertEquals("12/04", DisplayFormat.numericDate(d, DateFormat.MDY))
        assertEquals("12-04", DisplayFormat.numericDate(d, DateFormat.YMD))
        assertEquals("04/12/26", DisplayFormat.numericDate(d, DateFormat.DMY, withYear = true))
        assertEquals("26-12-04", DisplayFormat.numericDate(d, DateFormat.YMD, withYear = true))
    }

    @Test fun dateTimeUsesBothChoices() {
        val i = Instant.parse("2026-12-04T14:30:00Z")
        assertEquals("04/12 14:30", DisplayFormat.dateTime(i, DisplayPrefs(), TimeZone.UTC))
        assertEquals("12/04 " + isolateLtr("2:30 PM"), DisplayFormat.dateTime(i, DisplayPrefs(TimeFormat._12H, DateFormat.MDY), TimeZone.UTC))
    }

    @Test fun moneyIsGroupedAndPlacedPerLanguage() {
        assertEquals("6,352 ₪", DisplayFormat.money(6352.4, "ILS", "he"))
        assertEquals("₪6,352", DisplayFormat.money(6352.4, "ILS", "en"))
        assertEquals("-1,234,568 ₪", DisplayFormat.money(-1234567.6, "ILS", "he"))
        assertEquals("187", DisplayFormat.money(187.0, null, "en"))
        assertEquals("0", DisplayFormat.grouped(-0.2))
    }

    @Test fun durationsKeepTheTwoLargestUnits() {
        assertEquals(listOf(14L to DurationUnit.Days, 6L to DurationUnit.Hours), DisplayFormat.durationParts(14 * 86_400L + 6 * 3_600 + 59))
        assertEquals(listOf(2L to DurationUnit.Hours, 5L to DurationUnit.Minutes), DisplayFormat.durationParts(2 * 3_600L + 5 * 60))
        assertEquals(listOf(3L to DurationUnit.Days), DisplayFormat.durationParts(3 * 86_400L))
        assertEquals(listOf(0L to DurationUnit.Minutes), DisplayFormat.durationParts(30))
    }
}
