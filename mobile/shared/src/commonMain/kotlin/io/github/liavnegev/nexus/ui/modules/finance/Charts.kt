package io.github.liavnegev.nexus.ui.modules.finance

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// Simple Compose-Canvas charts mirroring the web's line-chart.tsx / bar-chart.tsx. Time always
// runs left to right (also in Hebrew), so the drawing is forced LTR. Touch or drag picks a point:
// its values show in a readout line above (a phone has no hover).

class ChartPoint(val x: Double, val y: Double, val label: String)

class LineSeries(val id: String, val label: String, val color: Color, val points: List<ChartPoint>, val area: Boolean = false, val smooth: Boolean = true)

private val AxisStyle = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 10.sp, fontFeatureSettings = "tnum")

/** [yMin]/[yMax] fixed, or null to fit the data. Series share their x values only loosely: the readout picks the nearest point of each. */
@Composable
fun LineChart(
    series: List<LineSeries>,
    formatValue: (Double) -> String,
    modifier: Modifier = Modifier,
    zeroBased: Boolean = false,
    height: Int = 220,
    readoutIdle: String = "",
) {
    val all = series.flatMap { it.points }
    if (all.size < 2) return
    val xMin = all.minOf { it.x }
    val xMax = all.maxOf { it.x }
    val axis = if (zeroBased) zeroAxis(all.maxOf { it.y }) else fitAxis(all.minOf { it.y }, all.maxOf { it.y })
    val measurer = rememberTextMeasurer()
    val axisColor = MaterialTheme.colorScheme.onSurfaceVariant
    val gridColor = MaterialTheme.colorScheme.outlineVariant
    val labels = axis.ticks.map { formatValue(it) }
    // The reference series (first) decides which x positions can be picked.
    val ref = series.first().points
    var picked by remember(series) { mutableStateOf<Int?>(null) }

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
            val sel = picked?.let { ref.getOrNull(it) }
            Text(
                if (sel == null) readoutIdle else sel.label + "   " + series.joinToString("   ") { s ->
                    val p = s.points.minByOrNull { abs(it.x - sel.x) }
                    s.label + " " + (p?.let { formatValue(it.y) } ?: "–")
                },
                style = MaterialTheme.typography.labelMedium.merge(NexusNumbers),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.height(18.dp),
                maxLines = 1,
            )
            val labelW = remember(labels) { labels.maxOfOrNull { measurer.measure(it, AxisStyle).size.width } ?: 0 }
            Canvas(
                Modifier.fillMaxWidth().height(height.dp)
                    .pointerInput(ref) {
                        val padLeft = labelW + 8.dp.toPx()
                        fun pick(x: Float) {
                            val w = size.width - padLeft
                            val v = xMin + ((x - padLeft) / w).coerceIn(0f, 1f) * (xMax - xMin)
                            picked = ref.indices.minByOrNull { abs(ref[it].x - v) }
                        }
                        detectTapGestures { pick(it.x) }
                    }
                    .pointerInput(ref) {
                        val padLeft = labelW + 8.dp.toPx()
                        // Sideways only, so a scroll or pull-to-refresh can start on the chart too.
                        detectHorizontalDragGestures { change, _ ->
                            val w = size.width - padLeft
                            val v = xMin + ((change.position.x - padLeft) / w).coerceIn(0f, 1f) * (xMax - xMin)
                            picked = ref.indices.minByOrNull { abs(ref[it].x - v) }
                        }
                    },
            ) {
                val padLeft = labelW + 8.dp.toPx()
                val padTop = 6.dp.toPx()
                val padBottom = 6.dp.toPx()
                val w = size.width - padLeft
                val h = size.height - padTop - padBottom
                fun px(x: Double) = padLeft + (if (xMax == xMin) 0f else ((x - xMin) / (xMax - xMin)).toFloat()) * w
                fun py(y: Double) = padTop + (1f - ((y - axis.min) / (axis.max - axis.min)).toFloat()) * h

                axis.ticks.forEachIndexed { i, tick ->
                    val y = py(tick)
                    drawLine(gridColor, Offset(padLeft, y), Offset(size.width, y), strokeWidth = 1f)
                    val m = measurer.measure(labels[i], AxisStyle.copy(color = axisColor))
                    drawText(m, topLeft = Offset(padLeft - 6.dp.toPx() - m.size.width, y - m.size.height / 2f))
                }
                series.forEach { s ->
                    val pts = s.points.map { Offset(px(it.x), py(it.y)) }
                    val line = if (s.smooth) smoothPath(pts) else straightPath(pts)
                    if (s.area) {
                        val fill = Path().apply {
                            addPath(line)
                            lineTo(pts.last().x, padTop + h)
                            lineTo(pts.first().x, padTop + h)
                            close()
                        }
                        drawPath(fill, Brush.verticalGradient(listOf(s.color.copy(alpha = 0.22f), s.color.copy(alpha = 0f)), startY = padTop, endY = padTop + h))
                    }
                    drawPath(line, s.color, style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                }
                picked?.let { i ->
                    val p = ref.getOrNull(i) ?: return@let
                    val x = px(p.x)
                    drawLine(axisColor.copy(alpha = 0.5f), Offset(x, padTop), Offset(x, padTop + h), strokeWidth = 1f)
                    series.forEach { s ->
                        val q = s.points.minByOrNull { abs(it.x - p.x) } ?: return@forEach
                        drawCircle(s.color, 4.dp.toPx(), Offset(px(q.x), py(q.y)))
                    }
                }
            }
            // First, middle and last x labels.
            val xl = ref.first().label to ref.last().label
            Row(Modifier.fillMaxWidth().padding(start = 0.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(xl.first, style = MaterialTheme.typography.labelMedium.merge(NexusNumbers), color = axisColor)
                if (ref.size > 2) Text(ref[ref.size / 2].label, style = MaterialTheme.typography.labelMedium.merge(NexusNumbers), color = axisColor)
                Text(xl.second, style = MaterialTheme.typography.labelMedium.merge(NexusNumbers), color = axisColor)
            }
        }
    }
}

private fun straightPath(pts: List<Offset>): Path = Path().apply {
    pts.forEachIndexed { i, p -> if (i == 0) moveTo(p.x, p.y) else lineTo(p.x, p.y) }
}

/** The web's smoothPath: a monotone cubic through the points that never overshoots them. */
private fun smoothPath(pts: List<Offset>): Path {
    if (pts.size < 3) return straightPath(pts)
    val t = monotoneTangents(DoubleArray(pts.size) { pts[it].x.toDouble() }, DoubleArray(pts.size) { pts[it].y.toDouble() })
    return Path().apply {
        moveTo(pts[0].x, pts[0].y)
        for (i in 0 until pts.size - 1) {
            val a = pts[i]; val b = pts[i + 1]
            val third = (b.x - a.x) / 3f
            cubicTo(a.x + third, (a.y + t[i] * third).toFloat(), b.x - third, (b.y - t[i + 1] * third).toFloat(), b.x, b.y)
        }
    }
}

class BarGroup(val key: String, val label: String, val title: String, val values: List<Double>)

/** Grouped bars from zero (one colour per value index). The picked group's title and values show above; [footer] may add a line. */
@Composable
fun BarChart(
    groups: List<BarGroup>,
    colors: List<Color>,
    seriesLabels: List<String>,
    formatValue: (Double) -> String,
    formatAxis: (Double) -> String,
    modifier: Modifier = Modifier,
    height: Int = 200,
    footer: ((BarGroup) -> String?)? = null,
    readoutIdle: String = "",
) {
    if (groups.isEmpty()) return
    val measurer = rememberTextMeasurer()
    val axisColor = MaterialTheme.colorScheme.onSurfaceVariant
    val gridColor = MaterialTheme.colorScheme.outlineVariant
    val axis = zeroAxis(groups.maxOf { g -> g.values.maxOrNull() ?: 0.0 })
    val labels = axis.ticks.map { formatAxis(it) }
    var picked by remember(groups) { mutableStateOf<Int?>(null) }
    val every = max(1, kotlin.math.ceil(groups.size / 8.0).toInt())

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
            val sel = picked?.let { groups.getOrNull(it) }
            Text(
                if (sel == null) readoutIdle else sel.title + "   " +
                    sel.values.mapIndexed { i, v -> (seriesLabels.getOrNull(i)?.let { "$it " } ?: "") + formatValue(v) }.joinToString("   ") +
                    (footer?.invoke(sel)?.let { "   $it" } ?: ""),
                style = MaterialTheme.typography.labelMedium.merge(NexusNumbers),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.height(18.dp),
                maxLines = 1,
            )
            val labelW = remember(labels) { labels.maxOfOrNull { measurer.measure(it, AxisStyle).size.width } ?: 0 }
            val padLeftPx = labelW + with(LocalDensity.current) { 8.dp.toPx() }
            fun pick(x: Float, width: Int) {
                picked = ((x - padLeftPx) / ((width - padLeftPx) / groups.size)).toInt().coerceIn(0, groups.size - 1)
            }
            Canvas(
                Modifier.fillMaxWidth().height(height.dp)
                    .pointerInput(groups) { detectTapGestures { pick(it.x, size.width) } }
                    // Sideways the finger reads the bars, like the line chart, and does not turn the page.
                    .pointerInput(groups) { detectHorizontalDragGestures { change, _ -> pick(change.position.x, size.width) } },
            ) {
                val padLeft = labelW + 8.dp.toPx()
                val padTop = 6.dp.toPx()
                val labelH = 16.dp.toPx()
                val h = size.height - padTop - labelH
                val slot = (size.width - padLeft) / groups.size
                fun py(y: Double) = padTop + (1f - (y / axis.max).toFloat()) * h
                axis.ticks.forEachIndexed { i, tick ->
                    val y = py(tick)
                    drawLine(gridColor, Offset(padLeft, y), Offset(size.width, y), strokeWidth = 1f)
                    val m = measurer.measure(labels[i], AxisStyle.copy(color = axisColor))
                    drawText(m, topLeft = Offset(padLeft - 6.dp.toPx() - m.size.width, y - m.size.height / 2f))
                }
                val n = colors.size.coerceAtLeast(1)
                val inner = slot * 0.7f
                val barW = inner / n
                groups.forEachIndexed { gi, g ->
                    val x0 = padLeft + slot * gi + (slot - inner) / 2
                    g.values.forEachIndexed { vi, v ->
                        if (v > 0) {
                            val top = py(v)
                            val bar = Offset(x0 + barW * vi + 1f, top)
                            drawRoundedTopBar(colors[min(vi, colors.size - 1)].copy(alpha = if (picked == null || picked == gi) 1f else 0.45f), bar, Size(barW - 2f, padTop + h - top), 4.dp.toPx())
                        }
                    }
                    if (gi % every == 0) {
                        val m = measurer.measure(g.label, AxisStyle.copy(color = axisColor))
                        drawText(m, topLeft = Offset(padLeft + slot * gi + (slot - m.size.width) / 2, padTop + h + 2.dp.toPx()))
                    }
                }
            }
        }
    }
}

private fun DrawScope.drawRoundedTopBar(color: Color, topLeft: Offset, size: Size, radius: Float) {
    if (size.height < 0.5f || size.width <= 0f) return
    val r = min(radius, min(size.width / 2, size.height))
    val path = Path().apply {
        moveTo(topLeft.x, topLeft.y + size.height)
        lineTo(topLeft.x, topLeft.y + r)
        quadraticTo(topLeft.x, topLeft.y, topLeft.x + r, topLeft.y)
        lineTo(topLeft.x + size.width - r, topLeft.y)
        quadraticTo(topLeft.x + size.width, topLeft.y, topLeft.x + size.width, topLeft.y + r)
        lineTo(topLeft.x + size.width, topLeft.y + size.height)
        close()
    }
    drawPath(path, color)
}

