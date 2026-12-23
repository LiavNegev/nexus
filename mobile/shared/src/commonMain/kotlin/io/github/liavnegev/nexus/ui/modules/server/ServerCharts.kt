package io.github.liavnegev.nexus.ui.modules.server

import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.repo.Breakdown
import io.github.liavnegev.nexus.data.repo.HistoryPoint
import io.github.liavnegev.nexus.data.repo.MeterTone
import io.github.liavnegev.nexus.data.repo.ServerRepository
import io.github.liavnegev.nexus.data.repo.UsageRow
import io.github.liavnegev.nexus.data.repo.bucketMs
import io.github.liavnegev.nexus.data.repo.formatBytes
import io.github.liavnegev.nexus.data.repo.formatPercent
import io.github.liavnegev.nexus.data.repo.hasChartData
import io.github.liavnegev.nexus.data.repo.meterLit
import io.github.liavnegev.nexus.data.repo.meterTone
import io.github.liavnegev.nexus.data.repo.nearestIndex
import io.github.liavnegev.nexus.data.repo.niceMax
import io.github.liavnegev.nexus.data.repo.restCount
import io.github.liavnegev.nexus.data.repo.scaleX
import io.github.liavnegev.nexus.data.repo.scaleY
import io.github.liavnegev.nexus.data.repo.segments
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
import io.github.liavnegev.nexus.ui.kit.NxDivider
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

private val ranges = listOf("1h", "24h", "7d")

@Composable
private fun rangeLabel(r: String) = when (r) {
    "1h" -> stringResource(Res.string.server_range_1h)
    "7d" -> stringResource(Res.string.server_range_7d)
    else -> stringResource(Res.string.server_range_24h)
}

/**
 * A line over time on a Compose Canvas (the web's LineChart). The time axis always runs left to
 * right, also in Hebrew. A tap picks the nearest point: its value and time show above the chart.
 */
@Composable
fun LineChart(
    times: List<Long>,
    values: List<Double?>,
    format: (Double) -> String,
    modifier: Modifier = Modifier,
    fixedMax: Double? = null,
    selected: Long? = null,
    onSelect: ((Long) -> Unit)? = null,
    longTimes: Boolean = false,
) {
    val palette = nexusPalette()
    val top = niceMax(values.filterNotNull().maxOrNull() ?: 0.0, fixedMax)
    val from = times.firstOrNull() ?: 0L
    val to = times.lastOrNull() ?: 0L
    val selIndex = selected?.let { times.indexOf(it) }?.takeIf { it >= 0 }
    fun label(t: Long) = Instant.fromEpochMilliseconds(t)
    val startLabel = if (times.isEmpty()) "" else if (longTimes) formatInstant(label(from)) else formatTimeOnly(label(from))
    val endLabel = if (times.isEmpty()) "" else if (longTimes) formatInstant(label(to)) else formatTimeOnly(label(to))
    val selLabel = selIndex?.let { formatInstant(label(times[it])) }
    val numbers = MaterialTheme.typography.labelSmall.merge(NexusNumbers)

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
            Row(Modifier.fillMaxWidth().height(18.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(format(top), style = numbers, color = palette.muted)
                if (selIndex != null) {
                    val v = values[selIndex]
                    Text(
                        (if (v == null) "–" else format(v)) + " · " + selLabel,
                        style = MaterialTheme.typography.labelMedium.merge(NexusNumbers),
                        color = palette.accentInk,
                    )
                }
            }
            Canvas(
                Modifier.fillMaxWidth().height(120.dp).then(
                    if (onSelect == null) Modifier else Modifier.pointerInput(times, from, to) {
                        detectTapGestures { p ->
                            nearestIndex(times, from, to, size.width.toFloat(), p.x)?.let { onSelect(times[it]) }
                        }
                    },
                ),
            ) {
                val w = size.width
                val h = size.height
                // Grid: top, middle, bottom.
                listOf(0f, h / 2f, h).forEach { y -> drawLine(palette.border, Offset(0f, y), Offset(w, y), strokeWidth = 1f) }
                if (times.isNotEmpty()) {
                    segments(values).forEach { run ->
                        val pts = run.map { i -> Offset(scaleX(times[i], from, to, w), scaleY(values[i]!!, top, h)) }
                        if (pts.size == 1) {
                            drawCircle(palette.text, 2.5.dp.toPx(), pts[0])
                        } else {
                            val line = Path().apply { moveTo(pts[0].x, pts[0].y); pts.drop(1).forEach { lineTo(it.x, it.y) } }
                            val area = Path().apply {
                                moveTo(pts[0].x, h); pts.forEach { lineTo(it.x, it.y) }; lineTo(pts.last().x, h); close()
                            }
                            drawPath(area, palette.muted.copy(alpha = 0.12f))
                            drawPath(line, palette.text, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                        }
                    }
                    if (selIndex != null && values[selIndex] != null) {
                        val x = scaleX(times[selIndex], from, to, w)
                        val y = scaleY(values[selIndex]!!, top, h)
                        drawLine(palette.muted, Offset(x, 0f), Offset(x, h), strokeWidth = 1f)
                        drawCircle(palette.accent.copy(alpha = 0.25f), 9.dp.toPx(), Offset(x, y))
                        drawCircle(palette.accent, 4.dp.toPx(), Offset(x, y))
                    }
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(startLabel, style = numbers, color = palette.muted)
                Text(endLabel, style = numbers, color = palette.muted)
            }
        }
    }
}

/**
 * CPU and memory history for the host, or for one container ([container] set). On the host charts a
 * tapped point also shows who used what at that moment (the web's breakdown card).
 */
@Composable
fun HistoryCharts(server: ServerRepository, container: String? = null, cpuMax: Double? = null) {
    val scope = rememberCoroutineScope()
    var range by rememberChoice(if (container == null) "server.range" else "server.container.range", "24h", ranges)
    var selected by remember { mutableStateOf<Long?>(null) }
    val history = remember(range, container) { RemoteState(scope) { server.history(range, container) } }
    LaunchedEffect(history) { while (true) { history.refresh(); delay(60_000) } }
    OnAppRefresh { history.refresh() }
    val points: List<HistoryPoint>? = history.data?.points
    val hasData = points != null && hasChartData(points)

    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        SectionHeader(stringResource(Res.string.server_history))
        NxSegmented(ranges.map { it to rangeLabel(it) }, range, onSelect = { range = it; selected = null })
        if (points != null && !hasData) {
            NxCard { MutedText(stringResource(Res.string.server_no_history)) }
        } else {
            val pts = points.orEmpty()
            val times = pts.map { it.t }
            val onSelect: ((Long) -> Unit)? = if (container == null) { t -> selected = if (selected == t) null else t } else null
            NxCard {
                ServerCardTitle(stringResource(Res.string.server_cpu))
                LineChart(times, pts.map { it.cpu }, { formatPercent(it, if (it < 10 && it > 0) 1 else 0) }, fixedMax = cpuMax, selected = selected, onSelect = onSelect, longTimes = range == "7d")
            }
            NxCard {
                ServerCardTitle(stringResource(Res.string.server_memory))
                LineChart(times, pts.map { it.mem }, { ltrBytes(it) }, selected = selected, onSelect = onSelect, longTimes = range == "7d")
            }
        }
        if (container == null && hasData) {
            val sel = selected
            if (sel == null) MutedText(stringResource(Res.string.server_breakdown_hint))
            else BreakdownCard(server, range, sel) { selected = null }
        }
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
