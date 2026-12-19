package io.github.liavnegev.nexus.ui.modules.calendar

import io.github.liavnegev.nexus.api.models.WeekStart
import io.github.liavnegev.nexus.data.repo.CalEvent
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.atStartOfDayIn
import kotlinx.datetime.daysUntil
import kotlinx.datetime.isoDayNumber
import kotlinx.datetime.minus
import kotlinx.datetime.plus
import kotlinx.datetime.toInstant
import kotlinx.datetime.toLocalDateTime
import kotlin.math.abs
import kotlin.math.min
import kotlin.time.Instant

enum class CalView { Agenda, Month }

const val AGENDA_DAYS = 30

/** An event placed on the local time line. All-day events sit at local midnight, like the web panel. [end] is exclusive. */
data class CalSpan(val event: CalEvent, val start: LocalDateTime, val end: LocalDateTime)

/** Date math and display rules of the Calendar page (a port of the web page's date-utils, event-colors and calendar-display). */
object CalendarLogic {
    private val midnight = LocalTime(0, 0)

    fun addDays(d: LocalDate, n: Int): LocalDate = d.plus(n, DateTimeUnit.DAY)
    fun firstOfMonth(d: LocalDate): LocalDate = LocalDate(d.year, d.month, 1)

    /** Sunday = 0 … Saturday = 6, as `Date.getDay()` in the web code. */
    fun sundayBased(d: LocalDate): Int = d.dayOfWeek.isoDayNumber % 7

    /** The first day of the week on or before [date]. Sunday by default, Monday is a setting. */
    fun startOfWeek(date: LocalDate, weekStart: WeekStart): LocalDate {
        val offset = (sundayBased(date) - (if (weekStart == WeekStart.MONDAY) 1 else 0) + 7) % 7
        return addDays(date, -offset)
    }

    /** The whole weeks a month spans (4, 5 or 6), starting on the first day of the week. */
    fun monthGrid(month: LocalDate, weekStart: WeekStart): List<LocalDate> {
        val first = firstOfMonth(month)
        val gridStart = startOfWeek(first, weekStart)
        val daysInMonth = first.daysUntil(first.plus(1, DateTimeUnit.MONTH))
        val lead = gridStart.daysUntil(first)
        val weeks = (lead + daysInMonth + 6) / 7
        return List(weeks * 7) { addDays(gridStart, it) }
    }

    /** The days a view shows, as [from, to). */
    fun visibleRange(view: CalView, anchor: LocalDate, weekStart: WeekStart): Pair<LocalDate, LocalDate> = when (view) {
        CalView.Month -> {
            val days = monthGrid(anchor, weekStart)
            days.first() to addDays(days.last(), 1)
        }
        CalView.Agenda -> anchor to addDays(anchor, AGENDA_DAYS)
    }

    /** Moves the anchor one step back or forward: a month, or the agenda's 30 days. */
    fun shiftAnchor(view: CalView, anchor: LocalDate, direction: Int): LocalDate = when (view) {
        CalView.Month -> firstOfMonth(anchor).plus(direction, DateTimeUnit.MONTH)
        CalView.Agenda -> addDays(anchor, direction * AGENDA_DAYS)
    }

    /** ISO instants for the API's `from`/`to` of a day range, in the person's time zone. */
    fun rangeInstants(from: LocalDate, to: LocalDate, zone: TimeZone): Pair<String, String> =
        from.atStartOfDayIn(zone).toString() to to.atStartOfDayIn(zone).toString()

    /** Places an event on the local time line; null when it carries no usable time. */
    fun resolve(event: CalEvent, zone: TimeZone): CalSpan? = try {
        if (event.allDay && event.startDate != null && event.endDate != null) {
            CalSpan(event, LocalDateTime(LocalDate.parse(event.startDate), midnight), LocalDateTime(LocalDate.parse(event.endDate), midnight))
        } else {
            val s = Instant.parse(event.startIso ?: return null).toLocalDateTime(zone)
            val e = Instant.parse(event.endIso ?: return null).toLocalDateTime(zone)
            CalSpan(event, s, e)
        }
    } catch (_: Exception) {
        null
    }

    /** Does the span touch the local [day]? */
    fun overlapsDay(span: CalSpan, day: LocalDate): Boolean =
        span.start < LocalDateTime(addDays(day, 1), midnight) && span.end > LocalDateTime(day, midnight)

    /** The day's events: all-day first, then by start time. */
    fun eventsOn(spans: List<CalSpan>, day: LocalDate): List<CalSpan> =
        spans.filter { overlapsDay(it, day) }.sortedWith(compareBy<CalSpan> { !it.event.allDay }.thenBy { it.start })

    /** The last day an all-day event covers (storage keeps the day after it). */
    fun lastDay(span: CalSpan): LocalDate = if (span.event.allDay) addDays(span.end.date, -1) else span.end.date

    // ---- birthdays (apps/web calendar-display) ----

    private val birthdaySuffix = Regex("^(.*?)\\s*['’]s birthday\\s*$", RegexOption.IGNORE_CASE)
    private val hebrew = Regex("[\\u0590-\\u05FF]")
    private val alreadyBirthday = Regex("יום\\s?הולדת|יומהולדת|birthday", RegexOption.IGNORE_CASE)

    fun isBirthdayTitle(title: String) = birthdaySuffix.matches(title)

    /**
     * Fixes Google's mixed-language birthday titles ("<name>'s birthday"). [format] writes the
     * birthday in the UI language and gets the name and whether it is written in Hebrew.
     */
    fun displayTitle(title: String, format: (name: String, hebrewName: Boolean) -> String): String {
        val match = birthdaySuffix.matchEntire(title) ?: return title
        val name = match.groupValues[1].trim()
        if (name.isEmpty()) return title
        if (alreadyBirthday.containsMatchIn(name)) return name
        return format(name, hebrew.containsMatchIn(name))
    }

    // ---- routines ----

    /**
     * Which events are daily routines (Wake up, Sleep…) that crowd out the real ones: repeating,
     * timed, same calendar and title, and either on at least 5 distinct days inside some 7-day
     * window, or on at least 70% of the Sun–Thu days of the range (3 or more). Weekly meetings,
     * all-day events and birthdays are never routines.
     */
    fun findRoutineIds(spans: List<CalSpan>, from: LocalDate, to: LocalDate): Set<String> {
        val series = LinkedHashMap<String, Pair<MutableSet<LocalDate>, MutableList<String>>>()
        for (s in spans) {
            val e = s.event
            if (!e.isRecurring || e.allDay || isBirthdayTitle(e.title)) continue
            val entry = series.getOrPut(e.calendarId + "\u0000" + e.title.trim().lowercase()) { mutableSetOf<LocalDate>() to mutableListOf() }
            entry.first.add(s.start.date)
            entry.second.add(e.id)
        }
        val workSet = HashSet<LocalDate>()
        var d = from
        while (d < to) {
            if (sundayBased(d) <= 4) workSet.add(d)
            d = addDays(d, 1)
        }
        val routines = HashSet<String>()
        for ((days, ids) in series.values) {
            val sorted = days.sorted()
            var dense = false
            var i = 0
            while (i + 4 < sorted.size && !dense) {
                if (sorted[i].daysUntil(sorted[i + 4]) <= 6) dense = true
                i++
            }
            val workHits = sorted.count { it in workSet }
            val mostWorkDays = workSet.size >= 3 && workHits.toDouble() / workSet.size >= 0.7
            if (dense || mostWorkDays) routines.addAll(ids)
        }
        return routines
    }

    // ---- colours (apps/web event-colors) ----

    /** Google's eleven event colours by colorId, in the order the picker shows them, with Google's own hex for matching. */
    val eventColors: List<Pair<String, String>> = listOf(
        "11" to "#d50000", "4" to "#e67c73", "6" to "#f4511e", "5" to "#f6bf26", "2" to "#33b679", "10" to "#0b8043",
        "7" to "#039be5", "9" to "#3f51b5", "1" to "#7986cb", "3" to "#8e24aa", "8" to "#616161",
    )
    const val FALLBACK_COLOR_ID = "8"
    private val colorIds = eventColors.map { it.first }.toSet()

    private fun hsl(hex: String): Triple<Double, Double, Double>? {
        val v = hex.removePrefix("#")
        if (!Regex("^[0-9a-fA-F]{6}$").matches(v)) return null
        val (r, g, b) = listOf(0, 2, 4).map { v.substring(it, it + 2).toInt(16) / 255.0 }
        val max = maxOf(r, g, b)
        val min = minOf(r, g, b)
        val l = (max + min) / 2
        val d = max - min
        if (d == 0.0) return Triple(0.0, 0.0, l)
        val s = d / (1 - abs(2 * l - 1))
        val h = when (max) {
            r -> ((g - b) / d + 6) % 6
            g -> (b - r) / d + 2
            else -> (r - g) / d + 4
        }
        return Triple(h * 60, s, l)
    }

    private val googleHsl = eventColors.filter { it.first != FALLBACK_COLOR_ID }.map { it.first to hsl(it.second)!! }

    /** The Nexus colour id nearest to any hex colour (a calendar's own colour in Google). Greys go to graphite. */
    fun nearestColorId(hex: String): String {
        val (h, s, l) = hsl(hex) ?: return FALLBACK_COLOR_ID
        if (s < 0.15) return FALLBACK_COLOR_ID
        var best = FALLBACK_COLOR_ID
        var bestDistance = Double.MAX_VALUE
        for ((id, c) in googleHsl) {
            val hue = min(abs(h - c.first), 360 - abs(h - c.first)) / 180
            val distance = hue * 2 + abs(l - c.third) + abs(s - c.second) * 0.5
            if (distance < bestDistance) {
                bestDistance = distance
                best = id
            }
        }
        return best
    }

    /** The colorId an event is drawn in: its own, else its calendar's (matched), else graphite. */
    fun eventColorId(event: CalEvent, calendarColors: Map<String, String?>): String {
        if (event.colorId != null && event.colorId in colorIds) return event.colorId
        val hex = calendarColors[event.calendarId]
        return if (hex != null) nearestColorId(hex) else FALLBACK_COLOR_ID
    }
}
