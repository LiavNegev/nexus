package io.github.liavnegev.nexus.data.repo

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/* Pure helpers of the Server page (the numbers the web page shows, drawn the same way). */

private val UNITS = listOf("B", "KB", "MB", "GB", "TB", "PB")

/** 1536 -> "1.5 KB". Same rule as the web panel's formatBytes. */
fun formatBytes(bytes: Double?): String {
    if (bytes == null || bytes.isNaN() || bytes.isInfinite()) return "–"
    var v = max(0.0, bytes)
    var unit = 0
    while (v >= 1024 && unit < UNITS.size - 1) { v /= 1024; unit++ }
    val digits = if (unit == 0 || v >= 100) 0 else 1
    return "${fixed(v, digits)} ${UNITS[unit]}"
}

fun formatPercent(value: Double?, digits: Int = 0): String =
    if (value == null || value.isNaN() || value.isInfinite()) "–" else "${fixed(value, digits)}%"

/** Fixed decimals without java.text (commonMain). */
fun fixed(v: Double, digits: Int): String {
    if (digits <= 0) return v.roundToInt().toString()
    val f = 10.0.pow(digits)
    val scaled = (abs(v) * f).roundToInt()
    val whole = scaled / f.toInt()
    val frac = (scaled % f.toInt()).toString().padStart(digits, '0')
    return (if (v < 0 && scaled != 0) "-" else "") + "$whole.$frac"
}

/** Segments lit by the 20-block meter: any value above the minimum lights at least one. */
fun meterLit(value: Double, min: Double = 0.0, max: Double = 100.0, segments: Int = 20): Int {
    val clamped = value.coerceIn(min, max)
    if (clamped <= min) return 0
    val fraction = (clamped - min) / (max - min)
    return max(1, (fraction * segments).roundToInt())
}

enum class MeterTone { Normal, Warning, Danger }

fun meterTone(value: Double, warnAt: Double = 80.0, dangerAt: Double = 90.0): MeterTone =
    if (value >= dangerAt) MeterTone.Danger else if (value >= warnAt) MeterTone.Warning else MeterTone.Normal

enum class StatusTone { Good, Warning, Bad, Idle }

/** One verdict per container: run state, health check and exit code combined (web `statusTone`). */
fun statusTone(c: ContainerView): StatusTone = when {
    c.state == "running" -> when (c.health) { "unhealthy" -> StatusTone.Bad; "starting" -> StatusTone.Warning; else -> StatusTone.Good }
    c.state == "restarting" -> StatusTone.Warning
    c.state == "dead" || c.oomKilled -> StatusTone.Bad
    c.state == "exited" && c.exitCode !in listOf(0, 137, 143) -> StatusTone.Bad
    else -> StatusTone.Idle
}

enum class SortMode { Stack, Cpu, Memory, Name }

/** One flat list, heaviest first; stopped containers (no reading) at the end, by name. */
fun sortContainers(list: List<ContainerView>, mode: SortMode): List<ContainerView> {
    if (mode == SortMode.Stack) return list
    fun value(c: ContainerView) = if (mode == SortMode.Cpu) c.cpuPct else if (mode == SortMode.Memory) c.memUsed else null
    return list.sortedWith { a, b ->
        if (mode != SortMode.Name) {
            val d = (value(b) ?: -1.0).compareTo(value(a) ?: -1.0)
            if (d != 0) return@sortedWith d
        }
        a.name.compareTo(b.name, ignoreCase = true)
    }
}

/** Stacks alphabetically, loose containers (null project) last. */
fun groupByProject(list: List<ContainerView>): List<Pair<String?, List<ContainerView>>> =
    list.groupBy { it.project }.entries
        .sortedWith { a, b ->
            val x = a.key; val y = b.key
            if (x == null) 1 else if (y == null) -1 else x.compareTo(y, ignoreCase = true)
        }
        .map { it.key to it.value }

// ---- charts ----

/** A "nice" top for the y axis (1, 2, 2.5, 5 x 10^n), unless the caller fixes it (CPU = 100). */
fun niceMax(maxValue: Double, fixedMax: Double? = null): Double {
    if (fixedMax != null) return fixedMax
    if (maxValue <= 0 || maxValue.isNaN()) return 1.0
    val exp = floor(log10(maxValue))
    val base = 10.0.pow(exp)
    val f = maxValue / base
    val nice = when { f <= 1 -> 1.0; f <= 2 -> 2.0; f <= 2.5 -> 2.5; f <= 5 -> 5.0; else -> 10.0 }
    return nice * base
}

/** 0 at the bottom ([height]), 1 at the top. Values above [top] are clamped to the plot. */
fun scaleY(value: Double, top: Double, height: Float): Float =
    height - (min(max(value, 0.0), top) / top * height).toFloat()

/** Maps timestamps onto 0..[width]. A single instant sits in the middle. */
fun scaleX(t: Long, from: Long, to: Long, width: Float): Float =
    if (to <= from) width / 2f else ((t - from).toDouble() / (to - from) * width).toFloat()

/**
 * Runs of consecutive non-null values, so a gap in the data breaks the line instead of
 * drawing a wrong slope across it.
 */
fun <T> segments(values: List<T?>): List<IntRange> {
    val out = ArrayList<IntRange>()
    var start = -1
    values.forEachIndexed { i, v ->
        if (v != null) { if (start < 0) start = i } else if (start >= 0) { out += start..(i - 1); start = -1 }
    }
    if (start >= 0) out += start..values.lastIndex
    return out
}

/** [segments], also broken where two neighbours are more than [gapMs] apart. */
fun chartRuns(times: List<Long>, values: List<Double?>, gapMs: Long): List<IntRange> = segments(values).flatMap { run ->
    val out = ArrayList<IntRange>()
    var start = run.first
    for (i in run.first + 1..run.last) if (times[i] - times[i - 1] > gapMs) { out += start until i; start = i }
    out += start..run.last
    out
}

/** First index whose time is at least [t]; the list's size when there is none. */
private fun firstAt(times: List<Long>, t: Long): Int = times.binarySearch(t).let { if (it >= 0) it else -it - 1 }

/** The points to draw for [from]..[to]: those inside plus one on each side, so the line reaches the edges. */
fun visibleSlice(times: List<Long>, from: Long, to: Long): IntRange? {
    if (times.isEmpty() || to < from) return null
    val first = (firstAt(times, from) - 1).coerceAtLeast(0)
    val last = firstAt(times, to).coerceAtMost(times.lastIndex)
    return if (times[last] < from || times[first] > to) null else first..last
}

/** The visible point with a value closest to [fraction] of the width; null when none is visible. */
fun nearestVisible(times: List<Long>, values: List<Double?>, from: Long, to: Long, fraction: Float): Int? {
    val slice = visibleSlice(times, from, to) ?: return null
    val at = from + ((to - from) * fraction.toDouble()).toLong()
    return slice.filter { times[it] in from..to && values[it] != null }.minByOrNull { abs(times[it] - at) }
}

/** "14:30" -> "14:30:07" and "2:30 PM" -> "2:30:07 PM" (every zone's offset is whole minutes). */
fun clockWithSeconds(clock: String, epochMs: Long): String {
    val seconds = (epochMs / 1000 % 60).toString().padStart(2, '0')
    return clock.replace(Regex("(\\d:\\d{2})")) { it.value + ":" + seconds }
}

/** Length of one chart bucket per range (the server's date_bin width), in ms. */
fun bucketMs(range: String): Long = when (range) { "live" -> 2_000L; "1h" -> 30_000L; "7d" -> 30 * 60_000L; else -> 5 * 60_000L }

/** True when a history answer has enough points to draw (web `hasData`). */
fun hasChartData(points: List<HistoryPoint>): Boolean = points.count { it.cpu != null || it.mem != null } >= 2

// ---- logs ----

private val ANSI = Regex("\u001B\\[[0-9;?]*[ -/]*[@-~]")
private val STAMP = Regex("^(\\d{4}-\\d{2}-\\d{2}T[\\d:.]+Z?)\\s")

data class LogLine(val id: Int, val time: String?, val text: String)

/** "HH:MM:SS" out of Docker's RFC 3339 prefix (UTC; the web shows local time, the app shows the log's own clock). */
private fun clockOf(stamp: String): String? = Regex("T(\\d{2}:\\d{2}:\\d{2})").find(stamp)?.groupValues?.get(1)

fun parseLogLines(raw: String, firstId: Int = 0): List<LogLine> {
    if (raw.isEmpty()) return emptyList()
    return raw.split('\n').filter { it.isNotEmpty() }.mapIndexed { i, line ->
        val clean = line.replace(ANSI, "").trimEnd('\r')
        val m = STAMP.find(clean)
        if (m == null) LogLine(firstId + i, null, clean)
        else LogLine(firstId + i, clockOf(m.groupValues[1]), clean.substring(m.value.length))
    }
}

fun filterLogLines(lines: List<LogLine>, needle: String): List<LogLine> {
    val n = needle.trim().lowercase()
    return if (n.isEmpty()) lines else lines.filter { it.text.lowercase().contains(n) }
}

/** Top rows of a breakdown plus the "N more" remainder (web `Usage`). */
data class UsageRow(val label: String?, val value: Double, val kind: Kind) {
    enum class Kind { Container, Rest, Outside }
}

fun usageRows(items: List<Pair<String, Double?>>, outside: Double?, top: Int = 8): List<UsageRow> {
    val sorted = items.filter { (it.second ?: 0.0) > 0 }.sortedByDescending { it.second!! }
    val head = sorted.take(top).map { UsageRow(it.first, it.second!!, UsageRow.Kind.Container) }
    val rest = sorted.drop(top).sumOf { it.second!! }
    return head +
        (if (rest > 0) listOf(UsageRow(null, rest, UsageRow.Kind.Rest)) else emptyList()) +
        (if (outside != null && outside > 0) listOf(UsageRow(null, outside, UsageRow.Kind.Outside)) else emptyList())
}

fun restCount(itemCount: Int, top: Int = 8): Int = max(0, itemCount - top)

