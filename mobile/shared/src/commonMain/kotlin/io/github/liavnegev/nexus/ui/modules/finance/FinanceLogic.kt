package io.github.liavnegev.nexus.ui.modules.finance

import io.github.liavnegev.nexus.data.repo.DayTotals
import io.github.liavnegev.nexus.data.repo.MonthTotals
import kotlinx.datetime.LocalDate
import kotlinx.datetime.plus
import kotlinx.datetime.DatePeriod
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.min
import kotlin.math.pow

// Pure finance logic, ported from apps/web: lib/money.tsx, finance/cash-flow-data.ts,
// finance/sampling.ts and components/{line-chart,chart-paths}. No Compose here, so it is unit-tested.

private val SYMBOLS = mapOf("ILS" to "₪", "USD" to "$", "EUR" to "€", "GBP" to "£")

/**
 * The web's one money formatter. [whole] = no decimals (summaries, axes), otherwise two. With
 * [signed] a gain gets a "+" (a loss always has its "-"). English puts the symbol first
 * ("₪1,234.50"), Hebrew after the number ("1,234.50 ₪"). The result is plain text; show it in a
 * left-to-right island with [isolateLtr].
 */
fun formatMoney(language: String, amount: Double, currency: String = "ILS", whole: Boolean = false, signed: Boolean = false): String {
    val digits = if (whole) 0 else 2
    val factor = 10.0.pow(digits)
    val scaled = floor(abs(amount) * factor + 0.5).toLong()
    val intPart = (scaled / factor.toLong()).toString().reversed().chunked(3).joinToString(",").reversed()
    val number = if (digits == 0) intPart else intPart + "." + (scaled % factor.toLong()).toString().padStart(digits, '0')
    val sign = when {
        scaled == 0L -> ""
        amount < 0 -> "-"
        signed -> "+"
        else -> ""
    }
    val code = currency.uppercase()
    val symbol = SYMBOLS[code]
    return when {
        symbol != null && language == "he" -> "$sign$number $symbol"
        symbol != null -> "$sign$symbol$number"
        else -> "$sign$code $number"
    }
}

/** Keeps sign, digits and symbol in one left-to-right run inside Hebrew text. */
fun isolateLtr(text: String): String = "\u2066$text\u2069"

/** "•••• 1234": enough to recognise an account without showing the whole number. */
fun maskNumber(value: String): String = if (value.length > 4) "•••• ${value.takeLast(4)}" else value

// ---- cash flow (cash-flow-data.ts) ----

/** "2026-11" moved by whole months. */
fun addMonths(month: String, months: Int): String {
    val year = month.substring(0, 4).toInt()
    val number = month.substring(5, 7).toInt()
    val total = year * 12 + (number - 1) + months
    return "${total / 12}-${((total % 12) + 1).toString().padStart(2, '0')}"
}

/** The last [count] calendar months up to [current], oldest first, zero for a month without movements; months before the first with data are left out. */
fun monthsInRange(months: List<MonthTotals>, current: String, count: Int): List<MonthTotals> {
    val byMonth = months.associateBy { it.month }
    val first = months.minOfOrNull { it.month } ?: return emptyList()
    val result = mutableListOf<MonthTotals>()
    for (i in count - 1 downTo 0) {
        val month = addMonths(current, -i)
        if (month < first) continue
        result += byMonth[month] ?: MonthTotals(month, 0.0, 0.0)
    }
    return result
}

data class RunningTotal(val day: String, val income: Double, val expenses: Double)

private fun round2(v: Double) = floor(v * 100 + 0.5) / 100

/** Income and expenses added up day by day from the 1st of the month to [today]. */
fun runningTotals(days: List<DayTotals>, today: String): List<RunningTotal> {
    val byDay = days.associateBy { it.day }
    var income = 0.0
    var expenses = 0.0
    return (1..today.substring(8, 10).toInt()).map { n ->
        val day = today.substring(0, 8) + n.toString().padStart(2, '0')
        income += byDay[day]?.income ?: 0.0
        expenses += byDay[day]?.expenses ?: 0.0
        RunningTotal(day, round2(income), round2(expenses))
    }
}

/** The first month of bank history is usually partial; null when the data reaches back a full year. */
fun partialFirstMonth(months: List<MonthTotals>, current: String): String? {
    val first = months.minOfOrNull { it.month } ?: return null
    return if (first > addMonths(current, -11)) first else null
}

data class CashFlowSummary(val income: Double, val expenses: Double, val net: Double, val averageIncome: Double?, val averageExpenses: Double?)

/** Totals over the months shown; averages skip the current month and a partial first month. */
fun summarize(months: List<MonthTotals>, current: String, partialFirst: String?): CashFlowSummary {
    val income = months.sumOf { it.income }
    val expenses = months.sumOf { it.expenses }
    val complete = months.filter { it.month != current && it.month != partialFirst }
    return CashFlowSummary(
        income, expenses, income - expenses,
        if (complete.isEmpty()) null else complete.sumOf { it.income } / complete.size,
        if (complete.isEmpty()) null else complete.sumOf { it.expenses } / complete.size,
    )
}

/** Calendar months from the first month with data up to [current], both included. */
fun monthsSinceFirst(months: List<MonthTotals>, current: String): Int {
    val first = months.minOfOrNull { it.month } ?: current
    fun index(m: String) = m.substring(0, 4).toInt() * 12 + m.substring(5, 7).toInt()
    return index(current) - index(first) + 1
}

// ---- net worth (sampling.ts) ----

/** At most about [target] points, evenly spaced, newest and oldest kept; every point is a real one. */
fun <T> evenlySpaced(points: List<T>, target: Int = 32): List<T> {
    if (points.size <= target) return points
    val every = ceil((points.size - 1).toDouble() / (target - 1)).toInt()
    val result = mutableListOf<T>()
    var i = points.size - 1
    while (i >= 0) { result += points[i]; i -= every }
    if (result.last() !== points.first()) result += points.first()
    return result.reversed()
}

// ---- chart scaling (line-chart.tsx, chart-paths.ts) ----

/** Rounds up to 1, 2 or 5 times a power of ten. */
fun niceMax(value: Double): Double {
    if (value <= 0) return 1.0
    val power = 10.0.pow(floor(log10(value)))
    val scaled = value / power
    return (if (scaled <= 1) 1.0 else if (scaled <= 2) 2.0 else if (scaled <= 5) 5.0 else 10.0) * power
}

private fun niceStep(range: Double): Double {
    val power = 10.0.pow(floor(log10(range)))
    val scaled = range / power
    return (if (scaled <= 1) 1.0 else if (scaled <= 2) 2.0 else if (scaled <= 2.5) 2.5 else if (scaled <= 5) 5.0 else 10.0) * power
}

data class Axis(val min: Double, val max: Double, val ticks: List<Double>)

/** An axis that hugs the data with round ends, so small changes stay visible. */
fun fitAxis(lowIn: Double, highIn: Double): Axis {
    var low = lowIn
    var high = highIn
    if (high == low) {
        val pad = abs(high) * 0.05
        val p = if (pad == 0.0) 1.0 else pad
        low -= p; high += p
    }
    val step = niceStep((high - low) / 3)
    val mn = floor(low / step) * step
    val mx = ceil(high / step) * step
    val ticks = mutableListOf<Double>()
    var t = mn
    while (t <= mx + step / 2) { ticks += floor(t * 1e6 + 0.5) / 1e6; t += step }
    return Axis(mn, mx, ticks)
}

/** An axis from zero to a round maximum with [count] ticks. */
fun zeroAxis(maxValue: Double, count: Int = 4): Axis {
    val top = niceMax(maxValue)
    return Axis(0.0, top, (0..count).map { top * it / count })
}

private fun sign(v: Double) = if (v > 0) 1.0 else if (v < 0) -1.0 else 0.0

/**
 * Slopes for a smooth curve that never overshoots the data (Steffen's monotone cubic, as the
 * web's smoothPath). [xs] must increase. The curve between points i and i+1 has control points
 * (x_i + h/3, y_i + t_i*h/3) and (x_{i+1} - h/3, y_{i+1} - t_{i+1}*h/3).
 */
fun monotoneTangents(xs: DoubleArray, ys: DoubleArray): DoubleArray {
    val n = xs.size
    val t = DoubleArray(n)
    if (n < 3) {
        if (n == 2) { val s = if (xs[1] == xs[0]) 0.0 else (ys[1] - ys[0]) / (xs[1] - xs[0]); t[0] = s; t[1] = s }
        return t
    }
    val h = DoubleArray(n - 1) { xs[it + 1] - xs[it] }
    val s = DoubleArray(n - 1) { if (h[it] == 0.0) 0.0 else (ys[it + 1] - ys[it]) / h[it] }
    for (i in 1 until n - 1) {
        val p = if (h[i - 1] + h[i] == 0.0) 0.0 else (s[i - 1] * h[i] + s[i] * h[i - 1]) / (h[i - 1] + h[i])
        val v = (sign(s[i - 1]) + sign(s[i])) * min(min(abs(s[i - 1]), abs(s[i])), 0.5 * abs(p))
        t[i] = if (v.isNaN()) 0.0 else v
    }
    fun end(secant: Double, neighbour: Double): Double {
        val v = (3 * secant - neighbour) / 2
        if (sign(v) != sign(secant)) return 0.0
        return if (abs(v) > 3 * abs(secant)) 3 * secant else v
    }
    t[0] = end(s[0], t[1])
    t[n - 1] = end(s[n - 2], t[n - 2])
    return t
}

/** "2026-11-18" plus [days]. */
fun addDays(day: String, days: Int): String = LocalDate.parse(day).plus(DatePeriod(days = days)).toString()

/** Epoch days of a "YYYY-MM-DD", as a chart x value. */
fun dayNumber(day: String): Double = LocalDate.parse(day).toEpochDays().toDouble()
