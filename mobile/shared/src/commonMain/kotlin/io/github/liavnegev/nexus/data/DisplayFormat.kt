package io.github.liavnegev.nexus.data

import io.github.liavnegev.nexus.api.models.DateFormat
import io.github.liavnegev.nexus.api.models.TimeFormat
import io.github.liavnegev.nexus.api.models.WeekStart
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.number
import kotlinx.datetime.toLocalDateTime
import kotlin.math.abs
import kotlin.math.roundToLong
import kotlin.time.Instant

/**
 * The person's display choices from Settings > Display (ADR-021). They live on the server (in
 * /me), so the web panel and the app show times and dates the same way. Defaults match the
 * server's: 24-hour clock, day/month/year, week starting on Sunday.
 */
data class DisplayPrefs(
    val timeFormat: TimeFormat = TimeFormat._24H,
    val dateFormat: DateFormat = DateFormat.DMY,
    val weekStart: WeekStart = WeekStart.SUNDAY,
)

/** Plain-Kotlin formatting, kept free of Compose so it can be unit-tested. */
object DisplayFormat {
    private fun p2(n: Int) = n.toString().padStart(2, '0')

    /** "14:30" or "2:30 PM". */
    fun clock(hour: Int, minute: Int, format: TimeFormat): String = when (format) {
        TimeFormat._24H -> "${p2(hour)}:${p2(minute)}"
        TimeFormat._12H -> {
            val h = if (hour % 12 == 0) 12 else hour % 12
            isolateLtr("$h:${p2(minute)} ${if (hour < 12) "AM" else "PM"}") // else Hebrew shows "PM 2:30"
        }
    }

    /** The same numeric dates as the web panel's formatNumericDate: 04/12, 12/04 or 12-04 (year optional). */
    fun numericDate(date: LocalDate, order: DateFormat, withYear: Boolean = false): String {
        val d = p2(date.day)
        val m = p2(date.month.number)
        val yy = p2(date.year % 100)
        return when (order) {
            DateFormat.YMD -> if (withYear) "$yy-$m-$d" else "$m-$d"
            DateFormat.MDY -> if (withYear) "$m/$d/$yy" else "$m/$d"
            DateFormat.DMY -> if (withYear) "$d/$m/$yy" else "$d/$m"
        }
    }

    fun clock(i: Instant, prefs: DisplayPrefs, zone: TimeZone = TimeZone.currentSystemDefault()): String {
        val t = i.toLocalDateTime(zone)
        return clock(t.hour, t.minute, prefs.timeFormat)
    }

    fun dateTime(i: Instant, prefs: DisplayPrefs, zone: TimeZone = TimeZone.currentSystemDefault()): String {
        val t: LocalDateTime = i.toLocalDateTime(zone)
        return numericDate(t.date, prefs.dateFormat) + " " + clock(t.hour, t.minute, prefs.timeFormat)
    }

    /** Thousands separators, no decimals: 6352.4 -> "6,352". Money and counts on the briefs are whole numbers. */
    fun grouped(value: Double): String {
        val n = value.roundToLong()
        val digits = abs(n).toString().reversed().chunked(3).joinToString(",").reversed()
        return if (n < 0) "-$digits" else digits
    }

    private val SYMBOLS = mapOf("ILS" to "₪", "USD" to "$", "EUR" to "€", "GBP" to "£")

    /**
     * Money as the web panel shows it: "6,352 ₪" in Hebrew, "₪6,352" in English. A minus sign
     * stays in front of the number in both.
     */
    fun money(value: Double, currency: String?, language: String): String {
        val symbol = SYMBOLS[currency?.uppercase()] ?: currency.orEmpty()
        val sign = if (value.roundToLong() < 0) "-" else ""
        val digits = grouped(abs(value))
        if (symbol.isEmpty()) return sign + digits
        return if (language == "he") "$sign$digits $symbol" else "$sign$symbol$digits"
    }

    /** Whole seconds to the two largest units, e.g. (14 d, 6 h) or (2 h, 5 m); a zero second unit is left out. */
    fun durationParts(seconds: Long): List<Pair<Long, DurationUnit>> {
        val d = seconds / 86_400
        val h = (seconds % 86_400) / 3_600
        val m = (seconds % 3_600) / 60
        return when {
            d > 0 -> listOf(d to DurationUnit.Days, h to DurationUnit.Hours).filter { it.first > 0 }
            h > 0 -> listOf(h to DurationUnit.Hours, m to DurationUnit.Minutes).filter { it.first > 0 }
            else -> listOf(m to DurationUnit.Minutes)
        }
    }

    enum class DurationUnit { Days, Hours, Minutes }
}
