package io.github.liavnegev.nexus.m1

import io.github.liavnegev.nexus.api.models.WeekStart
import io.github.liavnegev.nexus.data.repo.CalEvent
import io.github.liavnegev.nexus.ui.modules.calendar.CalSpan
import io.github.liavnegev.nexus.ui.modules.calendar.CalView
import io.github.liavnegev.nexus.ui.modules.calendar.CalendarLogic
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.TimeZone
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CalendarLogicTest {
    private val utc = TimeZone.UTC

    @Test fun startOfWeekFollowsTheSetting() {
        val wed = LocalDate(2026, 12, 16)
        assertEquals(LocalDate(2026, 12, 13), CalendarLogic.startOfWeek(wed, WeekStart.SUNDAY))
        assertEquals(LocalDate(2026, 12, 14), CalendarLogic.startOfWeek(wed, WeekStart.MONDAY))
        // A Sunday starts its own week for Sunday-first, and belongs to the previous one for Monday-first.
        assertEquals(LocalDate(2026, 12, 13), CalendarLogic.startOfWeek(LocalDate(2026, 12, 13), WeekStart.SUNDAY))
        assertEquals(LocalDate(2026, 12, 7), CalendarLogic.startOfWeek(LocalDate(2026, 12, 13), WeekStart.MONDAY))
    }

    @Test fun monthGridCoversWholeWeeks() {
        // December 2026 starts on a Tuesday and has 31 days: Sunday-first needs 5 weeks.
        val g = CalendarLogic.monthGrid(LocalDate(2026, 12, 19), WeekStart.SUNDAY)
        assertEquals(35, g.size)
        assertEquals(LocalDate(2026, 11, 29), g.first())
        assertEquals(LocalDate(2027, 1, 2), g.last())
        // February 2026 starts on a Sunday and has 28 days: exactly 4 weeks.
        assertEquals(28, CalendarLogic.monthGrid(LocalDate(2026, 2, 10), WeekStart.SUNDAY).size)
        // Monday-first, a month that starts on Sunday needs 6 rows for 31 days (Aug 2027 starts on a Sunday).
        assertEquals(42, CalendarLogic.monthGrid(LocalDate(2027, 8, 1), WeekStart.MONDAY).size)
    }

    @Test fun rangesAndShifting() {
        val (from, to) = CalendarLogic.visibleRange(CalView.Agenda, LocalDate(2026, 12, 19), WeekStart.SUNDAY)
        assertEquals(LocalDate(2027, 1, 18), to)
        assertEquals(LocalDate(2026, 12, 19), from)
        assertEquals(LocalDate(2027, 1, 1), CalendarLogic.shiftAnchor(CalView.Month, LocalDate(2026, 12, 19), 1))
        assertEquals(LocalDate(2026, 11, 1), CalendarLogic.shiftAnchor(CalView.Month, LocalDate(2026, 12, 19), -1))
        assertEquals(LocalDate(2026, 11, 19), CalendarLogic.shiftAnchor(CalView.Agenda, LocalDate(2026, 12, 19), -1))
    }

    private fun ev(id: String, start: String, end: String, title: String = "x", recurring: Boolean = false, allDay: Boolean = false, sd: String? = null, ed: String? = null) =
        CalEvent(id = id, calendarId = "c", title = title, allDay = allDay, start = start, end = end, startDate = sd, endDate = ed, recurring = recurring)

    @Test fun resolvesTimedAndAllDayEvents() {
        val timed = CalendarLogic.resolve(ev("1", "2026-12-20T07:30:00Z", "2026-12-20T08:00:00Z"), TimeZone.of("Asia/Jerusalem"))
        assertEquals(LocalDateTime(2026, 12, 20, 9, 30), timed!!.start)
        val allDay = CalendarLogic.resolve(ev("2", "2026-12-19T22:00:00Z", "2026-12-20T22:00:00Z", allDay = true, sd = "2026-12-20", ed = "2026-12-21"), utc)!!
        assertEquals(LocalDateTime(2026, 12, 20, 0, 0), allDay.start)
        assertEquals(LocalDate(2026, 12, 20), CalendarLogic.lastDay(allDay))
        assertNull(CalendarLogic.resolve(CalEvent(id = "3", calendarId = "c"), utc))
        // The contract's field names work too.
        assertNotNull(CalendarLogic.resolve(CalEvent(id = "4", calendarId = "c", startAt = "2026-12-20T07:30:00Z", endAt = "2026-12-20T08:00:00Z"), utc))
    }

    @Test fun overlapsDayHandlesExclusiveEndAndMultiDay() {
        val a = CalendarLogic.resolve(ev("a", "2026-12-20T22:00:00Z", "2026-12-21T02:00:00Z"), utc)!!
        assertTrue(CalendarLogic.overlapsDay(a, LocalDate(2026, 12, 20)))
        assertTrue(CalendarLogic.overlapsDay(a, LocalDate(2026, 12, 21)))
        assertFalse(CalendarLogic.overlapsDay(a, LocalDate(2026, 12, 22)))
        // Ends exactly at midnight: does not touch the next day.
        val b = CalendarLogic.resolve(ev("b", "2026-12-20T20:00:00Z", "2026-12-21T00:00:00Z"), utc)!!
        assertFalse(CalendarLogic.overlapsDay(b, LocalDate(2026, 12, 21)))
    }

    @Test fun allDayEventsSortFirst() {
        val timed = CalendarLogic.resolve(ev("t", "2026-12-20T08:00:00Z", "2026-12-20T09:00:00Z"), utc)!!
        val all = CalendarLogic.resolve(ev("d", "", "", allDay = true, sd = "2026-12-20", ed = "2026-12-21"), utc)!!
        assertEquals(listOf("d", "t"), CalendarLogic.eventsOn(listOf(timed, all), LocalDate(2026, 12, 20)).map { it.event.id })
    }

    @Test fun birthdayTitlesAreRewrittenInTheUiLanguage() {
        val fmt = { name: String, he: Boolean -> if (he) "LEAD:$name" else "OF:$name" }
        assertEquals("OF:Dana", CalendarLogic.displayTitle("Dana's birthday", fmt))
        assertEquals("LEAD:דנה", CalendarLogic.displayTitle("דנה's birthday", fmt))
        assertEquals("יום הולדת דנה", CalendarLogic.displayTitle("יום הולדת דנה's birthday", fmt))
        assertEquals("Dentist", CalendarLogic.displayTitle("Dentist", fmt))
        assertTrue(CalendarLogic.isBirthdayTitle("Dana\u2019s birthday"))
    }

    private fun span(e: CalEvent) = CalendarLogic.resolve(e, utc)!!

    @Test fun dailyRoutinesAreFoundButWeeklyMeetingsAreNot() {
        val from = LocalDate(2026, 12, 13)
        val to = LocalDate(2026, 12, 20)
        val wake = (13..17).map { d -> span(ev("w$d", "2026-12-${d}T05:00:00Z", "2026-12-${d}T05:30:00Z", title = "Wake up", recurring = true)) }
        val meeting = listOf(span(ev("m", "2026-12-14T10:00:00Z", "2026-12-14T11:00:00Z", title = "Weekly", recurring = true)))
        val oneOff = listOf(span(ev("o", "2026-12-15T10:00:00Z", "2026-12-15T11:00:00Z", title = "Wake up")))
        val ids = CalendarLogic.findRoutineIds(wake + meeting + oneOff, from, to)
        assertEquals((13..17).map { "w$it" }.toSet(), ids)
    }

    @Test fun workWeekRoutineSkippingTheWeekendIsFound() {
        // Sun-Thu 13..17 = 5 days in a 7-day window already; use a range of 3 work days with all hit.
        val from = LocalDate(2026, 12, 13)
        val to = LocalDate(2026, 12, 16) // Sun, Mon, Tue
        val spans = (13..15).map { d -> span(ev("r$d", "2026-12-${d}T06:00:00Z", "2026-12-${d}T06:30:00Z", title = "Gym", recurring = true)) }
        assertEquals(3, CalendarLogic.findRoutineIds(spans, from, to).size)
    }

    @Test fun nearestColorMatchesGoogleColoursAndGreysFallBack() {
        assertEquals("11", CalendarLogic.nearestColorId("#d50000"))
        assertEquals("7", CalendarLogic.nearestColorId("#039be5"))
        assertEquals("8", CalendarLogic.nearestColorId("#888888"))
        assertEquals("8", CalendarLogic.nearestColorId("not a colour"))
    }

    @Test fun eventColourPrefersItsOwnThenTheCalendars() {
        val colors = mapOf("c" to "#33b679")
        assertEquals("3", CalendarLogic.eventColorId(CalEvent(id = "1", calendarId = "c", colorId = "3"), colors))
        assertEquals("2", CalendarLogic.eventColorId(CalEvent(id = "1", calendarId = "c", colorId = "99"), colors))
        assertEquals("8", CalendarLogic.eventColorId(CalEvent(id = "1", calendarId = "other"), colors))
    }
}
