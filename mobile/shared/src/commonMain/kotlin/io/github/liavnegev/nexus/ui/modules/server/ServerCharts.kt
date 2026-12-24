package io.github.liavnegev.nexus.ui.modules.server

import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.withFrameNanos
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.layout.onVisibilityChanged
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.github.liavnegev.nexus.data.repo.Breakdown
import io.github.liavnegev.nexus.data.repo.HistoryPoint
import io.github.liavnegev.nexus.data.repo.LIVE_GAP_MS
import io.github.liavnegev.nexus.data.repo.LIVE_WINDOW_MS
import io.github.liavnegev.nexus.data.repo.LiveClock
import io.github.liavnegev.nexus.data.repo.LiveStatus
import io.github.liavnegev.nexus.data.repo.chartRuns
import io.github.liavnegev.nexus.data.repo.clockWithSeconds
import io.github.liavnegev.nexus.data.repo.mergeLive
import io.github.liavnegev.nexus.data.repo.nearestVisible
import io.github.liavnegev.nexus.data.repo.visibleSlice
import io.github.liavnegev.nexus.data.repo.MeterTone
import io.github.liavnegev.nexus.data.repo.ServerRepository
import io.github.liavnegev.nexus.data.repo.UsageRow
import io.github.liavnegev.nexus.data.repo.bucketMs
import io.github.liavnegev.nexus.data.repo.formatBytes
import io.github.liavnegev.nexus.data.repo.formatPercent
import io.github.liavnegev.nexus.data.repo.hasChartData
import io.github.liavnegev.nexus.data.repo.meterLit
import io.github.liavnegev.nexus.data.repo.meterTone
import io.github.liavnegev.nexus.data.repo.niceMax
import io.github.liavnegev.nexus.data.repo.restCount
import io.github.liavnegev.nexus.data.repo.scaleX
import io.github.liavnegev.nexus.data.repo.scaleY
import io.github.liavnegev.nexus.data.repo.usageRows
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.NxSegmented
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.RemoteState
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.formatTimeOnly
import kotlinx.coroutines.delay
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Instant
import io.github.liavnegev.nexus.ui.rememberChoice

/** The web's 20-block meter. Fills from the start edge (so from the right in Hebrew), like the web page. */
@Composable
fun SegmentedMeter(value: Double, label: String, modifier: Modifier = Modifier, min: Double = 0.0, max: Double = 100.0, warnAt: Double = 80.0, dangerAt: Double = 90.0) {
    val palette = nexusPalette()
    val lit = meterLit(value, min, max)
    val fill = when (meterTone(value, warnAt, dangerAt)) {
        MeterTone.Danger -> palette.danger
        MeterTone.Warning -> palette.warning
        MeterTone.Normal -> palette.muted
    }
    Row(modifier.fillMaxWidth().height(10.dp).semantics { contentDescription = label }, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        repeat(20) { i ->
            Box(Modifier.weight(1f).height(10.dp).background(if (i < lit) fill else palette.border, RoundedCornerShape(2.dp)))
        }
    }
}

private const val LIVE = "live"
private val ranges = listOf(LIVE, "1h", "24h", "7d")

@Composable
private fun rangeLabel(r: String) = when (r) {
    LIVE -> stringResource(Res.string.server_range_live)
    "1h" -> stringResource(Res.string.server_range_1h)
    "7d" -> stringResource(Res.string.server_range_7d)
    else -> stringResource(Res.string.server_range_24h)
}

/** What one chart draws: the points in time order, cut into runs where data is missing. */
@Immutable
private class ChartSeries(val times: List<Long>, val values: List<Double?>, val top: Double, gapMs: Long) {
    val runs: List<IntRange> = chartRuns(times, values, gapMs)
}

private val DECIMALS: (Double) -> String = { formatPercent(it, if (it < 10 && it > 0) 1 else 0) }

/**
 * A line over time on a Compose Canvas (the web's LineChart). The time axis always runs left to
 * right, also in Hebrew. [domain] is the whole time span; [view] says which part of it is visible
 * and where the finger reads. Both change on every frame while live or under a finger, so they are
 * read only while drawing and in the two small label rows, never here.
 */
@Composable
private fun TimeChart(
    series: ChartSeries,
    domain: () -> Pair<Long, Long>,
    view: ChartView,
    minSpanMs: Double,
    format: (Double) -> String,
    range: String,
    selected: Long? = null,
    /** Shows the newest value above the chart while nothing is touched (live). */
    showLatest: Boolean = false,
    onSelect: (Long) -> Unit = {},
) {
    val palette = nexusPalette()
    // A new scale glides too, so a memory jump does not make the whole line hop.
    val top = animateFloatAsState(series.top.toFloat())
    val numbers = MaterialTheme.typography.labelSmall.merge(NexusNumbers)
    val current by rememberUpdatedState(series)
    val currentDomain by rememberUpdatedState(domain)
    val currentSpan by rememberUpdatedState(minSpanMs)
    val tap by rememberUpdatedState(onSelect)
    val marked by rememberUpdatedState(selected)
    fun visible(): Pair<Long, Long> = currentDomain().let { (from, to) -> visibleRange(view.window, from, to) }
    /** The point under the finger, else the chosen one. */
    fun markedIndex(): Int? {
        val s = current
        view.scrub?.let { f -> return visible().let { (from, to) -> nearestVisible(s.times, s.values, from, to, f) } }
        return marked?.let { s.times.indexOf(it) }?.takeIf { it >= 0 }
    }
    val line = remember { Path() }
    val area = remember { Path() }

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
            Row(Modifier.fillMaxWidth().height(18.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(format(series.top), style = numbers, color = palette.muted)
                ChartReadout({ markedIndex() }, series, format, range, showLatest)
            }
            Canvas(
                Modifier.fillMaxWidth().height(120.dp).pointerInput(view) {
                    chartGestures(view, { currentDomain().let { (from, to) -> (to - from).toDouble() } }, { currentSpan }) { f ->
                        val (from, to) = visible()
                        nearestVisible(current.times, current.values, from, to, f)?.let { tap(current.times[it]) }
                    }
                },
            ) {
                val w = size.width
                val h = size.height
                // Grid: top, middle, bottom.
                listOf(0f, h / 2f, h).forEach { y -> drawLine(palette.border, Offset(0f, y), Offset(w, y), strokeWidth = 1f) }
                val (from, to) = visible()
                val times = series.times
                val slice = visibleSlice(times, from, to) ?: return@Canvas
                val scale = top.value.toDouble()
                fun point(i: Int) = Offset(scaleX(times[i], from, to, w), scaleY(series.values[i]!!, scale, h))
                clipRect {
                    series.runs.forEach { run ->
                        val first = maxOf(run.first, slice.first)
                        val last = minOf(run.last, slice.last)
                        if (first > last) return@forEach
                        val start = point(first)
                        if (first == last) { drawCircle(palette.text, 2.5.dp.toPx(), start); return@forEach }
                        line.rewind(); area.rewind()
                        line.moveTo(start.x, start.y)
                        area.moveTo(start.x, h); area.lineTo(start.x, start.y)
                        var end = start
                        for (i in first + 1..last) { end = point(i); line.lineTo(end.x, end.y); area.lineTo(end.x, end.y) }
                        area.lineTo(end.x, h); area.close()
                        drawPath(area, palette.muted.copy(alpha = 0.12f))
                        drawPath(line, palette.text, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                    }
                }
                val mark = markedIndex()?.takeIf { series.values[it] != null && times[it] in from..to } ?: return@Canvas
                val p = point(mark)
                drawLine(palette.muted, Offset(p.x, 0f), Offset(p.x, h), strokeWidth = 1f)
                drawCircle(palette.accent.copy(alpha = 0.25f), 9.dp.toPx(), p)
                drawCircle(palette.accent, 4.dp.toPx(), p)
            }
            AxisLabels({ visible() }, range)
        }
    }
}

/** Value and time of the marked point. Its own function, so a moving finger recomposes only this text. */
@Composable
private fun ChartReadout(marked: () -> Int?, series: ChartSeries, format: (Double) -> String, range: String, showLatest: Boolean) {
    val index by remember(series, range) { derivedStateOf { marked() } }
    val i = index
    val style = MaterialTheme.typography.labelMedium.merge(NexusNumbers)
    if (i != null && i in series.times.indices) {
        val at = Instant.fromEpochMilliseconds(series.times[i])
        val time = if (range == LIVE) clockWithSeconds(formatTimeOnly(at), series.times[i]) else formatInstant(at)
        Text((series.values[i]?.let(format) ?: "–") + " · " + time, style = style, color = nexusPalette().accentInk)
    } else if (showLatest) {
        series.values.lastOrNull { it != null }?.let { Text(format(it), style = style, color = nexusPalette().text) }
    }
}

/** The times at both ends of the axis; recomposes at most once a second. */
@Composable
private fun AxisLabels(visible: () -> Pair<Long, Long>, range: String) {
    val ends by remember(range) { derivedStateOf { visible().let { (a, b) -> a / 1000 to b / 1000 } } }
    val style = MaterialTheme.typography.labelSmall.merge(NexusNumbers)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        listOf(ends.first, ends.second).forEach { seconds ->
            val at = Instant.fromEpochMilliseconds(seconds * 1000)
            val text = when {
                seconds <= 0L -> ""
                range == "7d" -> formatInstant(at)
                range == LIVE -> clockWithSeconds(formatTimeOnly(at), seconds * 1000)
                else -> formatTimeOnly(at)
            }
            Text(text, style = style, color = nexusPalette().muted)
        }
    }
}

/** The live points and the time at the chart's right edge. [edgeMs] changes every frame: read it only while drawing. */
@Stable
private class LiveFeed {
    var points by mutableStateOf<List<HistoryPoint>>(emptyList())
    var status by mutableStateOf(LiveStatus.Connecting)
    var edgeMs by mutableLongStateOf(0L)
    val clock = LiveClock()
}

/** Streams while the charts are on the screen and the app is in front; the line slides by the frame clock. */
@Composable
private fun rememberLiveFeed(server: ServerRepository, container: String?, visible: Boolean): LiveFeed {
    val feed = remember(server, container) { LiveFeed() }
    var streaming by remember(feed) { mutableStateOf(visible) }
    // Scrolling past the charts and back should not reconnect each time.
    LaunchedEffect(feed, visible) { if (!visible) delay(3_000); streaming = visible }
    LaunchedEffect(feed, streaming) {
        if (streaming) server.live(
            container,
            onStatus = { if (it == LiveStatus.Live) feed.clock.reset(); feed.status = it },
            onPoints = { new ->
                feed.points = mergeLive(feed.points, new)
                new.lastOrNull()?.let { feed.clock.onSample(it.t) }
            },
        )
    }
    LaunchedEffect(feed, visible) { while (visible) withFrameNanos { feed.edgeMs = feed.clock.frame(it / 1_000_000) } }
    return feed
}

/**
 * CPU and memory over time for the host, or for one container ([container] set): live, or a stored
 * range. On the host's stored ranges a tapped point also shows who used what at that moment (the
 * web's breakdown card). While [paused] (a planned outage) the stored ranges ask for nothing.
 */
@Composable
fun HistoryCharts(server: ServerRepository, container: String? = null, cpuMax: Double? = null, paused: () -> Boolean = { false }) {
    var range by rememberChoice(if (container == null) "server.range" else "server.container.range", "24h", ranges)
    var selected by remember { mutableStateOf<Long?>(null) }
    val view = remember(range, container) { ChartView() }
    val zoomed by remember(view) { derivedStateOf { view.window != null } }
    var onScreen by remember { mutableStateOf(false) }

    // Any visible part counts. The pages beside this one in the swipe pager are composed but not visible.
    Column(Modifier.onVisibilityChanged(minFractionVisible = 0.01f) { onScreen = it }, verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        SectionHeader(stringResource(Res.string.server_history)) {
            if (zoomed) NxButton(stringResource(Res.string.server_chart_reset), { view.reset() }, variant = NxButtonVariant.Ghost, needsServer = false)
        }
        NxSegmented(ranges.map { it to rangeLabel(it) }, range, onSelect = { range = it; selected = null })
        if (range == LIVE) LiveCharts(server, container, cpuMax, view, onScreen)
        else StoredCharts(server, container, cpuMax, view, range, selected, paused) { selected = it }
    }
}

@Composable
private fun LiveCharts(server: ServerRepository, container: String?, cpuMax: Double?, view: ChartView, onScreen: Boolean) {
    val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateFlow.collectAsState()
    val feed = rememberLiveFeed(server, container, onScreen && lifecycle.isAtLeast(Lifecycle.State.STARTED))
    val domain: () -> Pair<Long, Long> = { feed.edgeMs.let { if (it == 0L) 0L to 0L else it - LIVE_WINDOW_MS to it } }
    ChartPair(feed.points, domain, view, LIVE, cpuMax, LIVE_GAP_MS, showLatest = true)
    MutedText(
        stringResource(
            when (feed.status) {
                LiveStatus.Connecting -> Res.string.server_live_connecting
                LiveStatus.Live -> Res.string.server_chart_hint
                LiveStatus.Reconnecting -> Res.string.server_live_reconnecting
                LiveStatus.Unavailable -> Res.string.server_live_unavailable
            },
        ),
    )
}

@Composable
private fun StoredCharts(server: ServerRepository, container: String?, cpuMax: Double?, view: ChartView, range: String, selected: Long?, paused: () -> Boolean, onSelect: (Long?) -> Unit) {
    val scope = rememberCoroutineScope()
    val history = remember(range, container) { RemoteState(scope) { server.history(range, container) } }
    LaunchedEffect(history) { while (true) { if (!paused()) history.refresh(); delay(60_000) } }
    OnAppRefresh { if (!paused()) history.refresh() }
    val points = history.data?.points
    if (points != null && !hasChartData(points)) {
        NxCard { MutedText(stringResource(Res.string.server_no_history)) }
        return
    }
    val pts = points.orEmpty()
    val from = pts.firstOrNull()?.t ?: 0L
    val to = pts.lastOrNull()?.t ?: 0L
    // Stored ranges keep one line across missing buckets, as before; only empty values break it.
    ChartPair(pts, { from to to }, view, range, cpuMax, Long.MAX_VALUE, selected) { t -> if (container == null) onSelect(if (selected == t) null else t) }
    if (points == null) return
    MutedText(stringResource(Res.string.server_chart_hint))
    if (container == null) {
        if (selected == null) MutedText(stringResource(Res.string.server_breakdown_hint))
        else BreakdownCard(server, range, selected) { onSelect(null) }
    }
}

@Composable
private fun ChartPair(
    points: List<HistoryPoint>,
    domain: () -> Pair<Long, Long>,
    view: ChartView,
    range: String,
    cpuMax: Double?,
    gapMs: Long,
    selected: Long? = null,
    showLatest: Boolean = false,
    onSelect: (Long) -> Unit = {},
) {
    val times = remember(points) { points.map { it.t } }
    val minSpan = bucketMs(range) * 10.0
    val cpu = remember(points, cpuMax) { points.map { it.cpu }.let { v -> ChartSeries(times, v, niceMax(v.filterNotNull().maxOrNull() ?: 0.0, cpuMax), gapMs) } }
    val mem = remember(points) { points.map { it.mem }.let { v -> ChartSeries(times, v, niceMax(v.filterNotNull().maxOrNull() ?: 0.0), gapMs) } }
    NxCard {
        ServerCardTitle(stringResource(Res.string.server_cpu))
        TimeChart(cpu, domain, view, minSpan, DECIMALS, range, selected, showLatest, onSelect)
    }
    NxCard {
        ServerCardTitle(stringResource(Res.string.server_memory))
        TimeChart(mem, domain, view, minSpan, { ltrBytes(it) }, range, selected, showLatest, onSelect)
    }
}

@Composable
private fun BreakdownCard(server: ServerRepository, range: String, from: Long, onClose: () -> Unit) {
    var data by remember(range, from) { mutableStateOf<Breakdown?>(null) }
    var failed by remember(range, from) { mutableStateOf(false) }
    LaunchedEffect(range, from) {
        failed = false
        try { data = server.breakdown(range, from) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { failed = true }
    }
    val start = formatInstant(Instant.fromEpochMilliseconds(from))
    val end = formatTimeOnly(Instant.fromEpochMilliseconds(from + bucketMs(range)))
    NxCard {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(Res.string.server_breakdown_title, "$start – $end"), style = MaterialTheme.typography.titleSmall.merge(NexusNumbers), modifier = Modifier.weight(1f))
            NxIconButton(Lucide.X, stringResource(Res.string.server_breakdown_close), onClose)
        }
        val d = data
        when {
            failed -> Text(stringResource(Res.string.server_breakdown_failed), color = nexusPalette().danger)
            d == null -> LoadingSkeleton(SkeletonKind.List)
            d.containers.isEmpty() -> MutedText(stringResource(Res.string.server_breakdown_empty))
            else -> {
                UsageBlock(stringResource(Res.string.server_cpu), d.host.cpuPct, usageRows(d.containers.map { it.name to it.cpuPct }, d.outside.cpuPct), d.containers.count { (it.cpuPct ?: 0.0) > 0 }) { formatPercent(it, if (it < 10 && it > 0) 1 else 0) }
                UsageBlock(stringResource(Res.string.server_memory), d.host.memUsed, usageRows(d.containers.map { it.name to it.memUsed }, d.outside.memUsed), d.containers.count { (it.memUsed ?: 0.0) > 0 }) { ltrBytes(it) }
            }
        }
    }
}

@Composable
private fun UsageBlock(title: String, total: Double?, rows: List<UsageRow>, itemCount: Int, format: (Double) -> String) {
    val palette = nexusPalette()
    val scale = maxOf(total ?: 0.0, rows.maxOfOrNull { it.value } ?: 0.0, 1e-9)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            if (total != null) Text(stringResource(Res.string.server_breakdown_total, format(total)), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted)
        }
        rows.forEach { row ->
            val muted = row.kind != UsageRow.Kind.Container
            val name = when (row.kind) {
                UsageRow.Kind.Container -> row.label.orEmpty()
                UsageRow.Kind.Rest -> stringResource(Res.string.server_breakdown_rest, restCount(itemCount))
                UsageRow.Kind.Outside -> stringResource(Res.string.server_breakdown_outside)
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(name, style = MaterialTheme.typography.bodySmall, color = if (muted) palette.muted else palette.text, modifier = Modifier.weight(1f), maxLines = 1)
                    Text(format(row.value), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted, modifier = Modifier.padding(start = NexusSpace.sm))
                }
                Box(Modifier.fillMaxWidth().height(6.dp).background(palette.surface2, RoundedCornerShape(3.dp))) {
                    Box(Modifier.fillMaxWidth((row.value / scale).toFloat().coerceIn(0f, 1f)).height(6.dp).background(if (muted) palette.border else palette.muted, RoundedCornerShape(3.dp)))
                }
            }
        }
    }
}

/** The web's type-card-title inside a card. */
@Composable
internal fun ServerCardTitle(text: String) = Text(text, style = io.github.liavnegev.nexus.theme.NexusType.cardTitle(text))

/**
 * A size such as "15.3 GB" kept left-to-right inside Hebrew text; without the isolate the bidi
 * algorithm shows it as "GB 15.3". The web does the same with a `dir="ltr"` span.
 */
internal fun ltrBytes(bytes: Double?): String = isolateLtr(formatBytes(bytes).replace(' ', '\u00A0'))
