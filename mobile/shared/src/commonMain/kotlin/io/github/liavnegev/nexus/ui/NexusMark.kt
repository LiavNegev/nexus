package io.github.liavnegev.nexus.ui

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.theme.nexusPalette

/*
 * The Nexus mark (brand/svg/nexus-mark.svg: the N made of connected nodes), drawn in parts so it
 * can be animated. Same geometry as the brand file on its 100 x 100 grid: two silver ("ink")
 * verticals and two hollow ink nodes, an orange diagonal and two filled orange nodes. The ink is
 * lab-black on light backgrounds and silver on dark ones (nexus-mark-on-light.svg). A Canvas never
 * mirrors in RTL, so the N always reads the right way round.
 *
 * Lines are drawn in pen order: up the left side, down the diagonal, up the right side.
 */

val NexusOrange = Color(0xFFFF6B1A)
val NexusSilver = Color(0xFFD4D4D8)
val NexusLabBlack = Color(0xFF0D0D0D)

private val LINES = listOf(
    Offset(26f, 70f) to Offset(26f, 24f),
    Offset(26f, 24f) to Offset(74f, 76f),
    Offset(74f, 76f) to Offset(74f, 30f),
)
/** Node centres in pop-in order: bottom-left (hollow), top-left (orange), bottom-right (orange), top-right (hollow). */
private val NODES = listOf(Offset(26f, 76f), Offset(26f, 24f), Offset(74f, 76f), Offset(74f, 24f))
private fun isOrangeNode(i: Int) = i == 1 || i == 2

/**
 * One frame of the mark. [line] gives, for each line, the visible part as (from, to) fractions of
 * its length; [node] the scale (0 = hidden) of each node; [orangeAlpha] dims the orange nodes.
 */
@Composable
fun NexusMarkFrame(
    size: Dp,
    ink: Color,
    line: (Int) -> Pair<Float, Float>,
    node: (Int) -> Float,
    modifier: Modifier = Modifier,
    orangeAlpha: Float = 1f,
) {
    Canvas(modifier.size(size)) {
        val u = this.size.minDimension / 100f
        fun p(o: Offset) = Offset(o.x * u, o.y * u)
        LINES.forEachIndexed { i, (a, b) ->
            val (from, to) = line(i)
            if (to > from) {
                val s = a + (b - a) * from
                val e = a + (b - a) * to
                drawLine(if (i == 1) NexusOrange else ink, p(s), p(e), strokeWidth = 7f * u, cap = if (i == 1) StrokeCap.Round else StrokeCap.Butt)
            }
        }
        NODES.forEachIndexed { i, c -> drawNode(p(c), u, node(i), i, ink, orangeAlpha) }
    }
}

private fun DrawScope.drawNode(c: Offset, u: Float, scale: Float, i: Int, ink: Color, orangeAlpha: Float) {
    if (scale <= 0f) return
    if (isOrangeNode(i)) drawCircle(NexusOrange.copy(alpha = orangeAlpha), radius = 9f * u * scale, center = c)
    else drawCircle(ink, radius = 7.5f * u * scale, center = c, style = Stroke(width = 5f * u * scale))
}

/** The ink colour for the current theme. */
@Composable
fun markInk(): Color = if (nexusPalette() === io.github.liavnegev.nexus.theme.NexusDarkPalette) NexusSilver else NexusLabBlack

/** Visible part of a line at time [t] of the loop: draws in, holds, then erases from its start. */
private fun loopPart(t: Float, drawFrom: Float, drawTo: Float, eraseFrom: Float, eraseTo: Float): Pair<Float, Float> {
    val ease = CubicBezierEasing(0.42f, 0f, 0.58f, 1f)
    fun f(a: Float, b: Float) = ease.transform(((t - a) / (b - a)).coerceIn(0f, 1f))
    return when {
        t < eraseFrom -> 0f to f(drawFrom, drawTo)
        else -> f(eraseFrom, eraseTo) to 1f
    }
}

/**
 * The page loader: the N draws itself and erases again in a smooth 1.8 s loop (the web's
 * `.nx-loader`, same timings). With "Remove animations" on, Compose stops the clock and the mark
 * stays whole.
 */
@Composable
fun PageLoaderMark(size: Dp = 56.dp, modifier: Modifier = Modifier) {
    val transition = rememberInfiniteTransition(label = "nx-loader")
    val t by transition.animateFloat(0f, 1f, infiniteRepeatable(tween(1800, easing = LinearEasing)), label = "t")
    // Under "Remove animations" the value never moves from 0: show the finished mark instead.
    val still = t == 0f
    val windows = listOf(
        floatArrayOf(0f, .15f, .52f, .67f),
        floatArrayOf(.15f, .32f, .67f, .84f),
        floatArrayOf(.32f, .47f, .82f, .97f),
    )
    NexusMarkFrame(
        size, markInk(),
        line = { i -> if (still) 0f to 1f else windows[i].let { w -> loopPart(t, w[0], w[1], w[2], w[3]) } },
        node = { i -> if (isOrangeNode(i) && !still) 1f + 0.18f * pulse(t, if (i == 1) 0f else 0.17f) else 1f },
        modifier = modifier,
    )
}

/** A short swell of an orange node near the start of each loop. */
private fun pulse(t: Float, offset: Float): Float {
    val x = ((t - offset + 1f) % 1f)
    return when {
        x < 0.2f -> x / 0.2f
        x < 0.4f -> 1f - (x - 0.2f) / 0.2f
        else -> 0f
    }
}

/** Timeline of the launch animation (ms), shared by the splash so it knows when the mark is done. */
object LaunchTimeline {
    val nodeStart = longArrayOf(50, 170, 290, 410)
    const val NODE_MS = 420L
    val lineStart = longArrayOf(620, 940, 1340)
    val lineMs = longArrayOf(340, 420, 340)
    const val WORD_START = 1620L
    const val WORD_MS = 550L
    const val BREATHE_START = 2300L
    /** When the launch animation has fully played. */
    const val DONE = WORD_START + WORD_MS
}

private val pop = CubicBezierEasing(0.34f, 1.56f, 0.64f, 1f)
private val draw = CubicBezierEasing(0.65f, 0f, 0.35f, 1f)

/** Launch animation frame at [ms] since it started: nodes pop in, the lines draw the N. */
@Composable
fun LaunchMark(ms: Long, size: Dp, ink: Color, modifier: Modifier = Modifier) {
    fun frac(start: Long, dur: Long) = ((ms - start).toFloat() / dur).coerceIn(0f, 1f)
    val breathe = if (ms < LaunchTimeline.BREATHE_START) 1f else {
        val x = ((ms - LaunchTimeline.BREATHE_START) % 1600L) / 1600f
        1f - 0.5f * (if (x < 0.5f) x * 2f else (1f - x) * 2f)
    }
    NexusMarkFrame(
        size, ink,
        line = { i -> 0f to draw.transform(frac(LaunchTimeline.lineStart[i], LaunchTimeline.lineMs[i])) },
        node = { i -> frac(LaunchTimeline.nodeStart[i], LaunchTimeline.NODE_MS).let { if (it == 0f) 0f else pop.transform(it) } },
        modifier = modifier,
        orangeAlpha = breathe,
    )
}

/** Easing for the wordmark's entrance, matching the web's cubic-bezier(.22,1,.36,1). */
val WordEase = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
