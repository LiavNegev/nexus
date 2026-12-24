package io.github.liavnegev.nexus.ui.modules.server

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.pointer.PointerInputScope
import kotlin.math.abs

/*
 * Touch on a time chart. The page around it scrolls vertically, refreshes on a pull and (in the
 * tab bar's pages) swipes sideways. So: a sideways drag, a short press and two fingers belong to
 * the chart, which consumes them before the parents see them; an up or down drag is left alone.
 */

/** The visible part of a chart's time axis, counted from its newest end so it slides along with live data. */
data class TimeWindow(val spanMs: Double, val endOffsetMs: Double)

/** First and last visible moment of [window] (null = everything) over data that spans [from]..[to]. */
fun visibleRange(window: TimeWindow?, from: Long, to: Long): Pair<Long, Long> {
    if (window == null || to <= from) return from to to
    val domain = (to - from).toDouble()
    val span = window.spanMs.coerceIn(1.0, domain)
    val end = to - window.endOffsetMs.coerceIn(0.0, domain - span)
    return (end - span).toLong() to end.toLong()
}

/** Zooms by [factor] (> 1 = closer) around [focus] (0 = left edge, 1 = right edge). Null = all of it again. */
fun zoomWindow(window: TimeWindow?, domainMs: Double, factor: Double, focus: Double, minSpanMs: Double): TimeWindow? {
    if (domainMs <= 0 || factor <= 0) return window
    val w = window ?: TimeWindow(domainMs, 0.0)
    val span = (w.spanMs / factor).coerceIn(minOf(minSpanMs, domainMs), domainMs)
    if (span >= domainMs * 0.999) return null
    // The moment under the fingers stays under the fingers.
    val focusFromEnd = w.endOffsetMs + w.spanMs * (1 - focus)
    return TimeWindow(span, (focusFromEnd - span * (1 - focus)).coerceIn(0.0, domainMs - span))
}

/** Moves the window by [dx], a fraction of the chart's width; to the right shows earlier times. */
fun panWindow(window: TimeWindow?, domainMs: Double, dx: Double): TimeWindow? =
    window?.copy(endOffsetMs = (window.endOffsetMs + dx * window.spanMs).coerceIn(0.0, maxOf(0.0, domainMs - window.spanMs)))

enum class ChartTouch { Undecided, Scrub, Transform, Page }

/**
 * Whose gesture it is, asked on every event until it is decided. [dx] and [dy] are the way since
 * the finger went down. Sideways wins ties, so a parent that swipes pages never gets there first.
 */
fun decideTouch(pointers: Int, dx: Float, dy: Float, heldMs: Long, slop: Float, pressMs: Long): ChartTouch = when {
    pointers >= 2 -> ChartTouch.Transform
    dx * dx + dy * dy > slop * slop -> if (abs(dx) >= abs(dy)) ChartTouch.Scrub else ChartTouch.Page
    heldMs >= pressMs -> ChartTouch.Scrub
    else -> ChartTouch.Undecided
}

/** What the fingers do to the charts of one page: CPU and memory share it, so they zoom and read together. */
@Stable
class ChartView {
    var window: TimeWindow? by mutableStateOf(null)
    /** The finger's place while it reads values, as a fraction of the width. */
    var scrub: Float? by mutableStateOf(null)

    fun reset() { window = null; scrub = null }
}

/** How long a still finger waits before it reads values. */
private const val PRESS_MS = 250L

/** [domainMs] and [minSpanMs] are read during the gesture; [onTap] gets the place as a fraction of the width. */
internal suspend fun PointerInputScope.chartGestures(view: ChartView, domainMs: () -> Double, minSpanMs: () -> Double, onTap: (Float) -> Unit) {
    fun fraction(x: Float) = if (size.width == 0) 0f else (x / size.width).coerceIn(0f, 1f)
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        var touch = ChartTouch.Undecided
        var heldMs = 0L
        var tapped = false
        try {
            while (true) {
                val event = if (touch == ChartTouch.Undecided) withTimeoutOrNull((PRESS_MS - heldMs).coerceAtLeast(1)) { awaitPointerEvent() } else awaitPointerEvent()
                if (event == null) {
                    touch = ChartTouch.Scrub
                    view.scrub = fraction(down.position.x)
                    continue
                }
                val pressed = event.changes.filter { it.pressed }
                if (pressed.isEmpty()) {
                    tapped = touch == ChartTouch.Undecided && event.changes.none { it.isConsumed }
                    event.changes.forEach { it.consume() }
                    break
                }
                val finger = pressed.firstOrNull { it.id == down.id } ?: pressed.first()
                if (touch == ChartTouch.Undecided) {
                    heldMs = finger.uptimeMillis - down.uptimeMillis
                    val way = finger.position - down.position
                    touch = if (event.changes.any { it.isConsumed }) ChartTouch.Page
                    else decideTouch(pressed.size, way.x, way.y, heldMs, viewConfiguration.touchSlop, PRESS_MS)
                } else if (pressed.size >= 2) touch = ChartTouch.Transform
                when (touch) {
                    ChartTouch.Undecided -> continue
                    ChartTouch.Page -> break // the page scrolls; awaitEachGesture waits for the finger to lift
                    ChartTouch.Scrub -> view.scrub = fraction(finger.position.x)
                    ChartTouch.Transform -> {
                        view.scrub = null
                        // One finger left of a pinch does nothing more: it must not pan or read by accident.
                        if (pressed.size >= 2 && size.width > 0) {
                            val domain = domainMs()
                            val focus = fraction(event.calculateCentroid(useCurrent = false).x).toDouble()
                            val zoomed = zoomWindow(view.window, domain, event.calculateZoom().toDouble(), focus, minSpanMs())
                            view.window = panWindow(zoomed, domain, (event.calculatePan().x / size.width).toDouble())
                        }
                    }
                }
                event.changes.forEach { it.consume() }
            }
        } finally {
            view.scrub = null
        }
        if (!tapped) return@awaitEachGesture
        // Only a zoomed chart has something to reset, so only there a tap waits for a second one.
        val second = if (view.window == null) null else withTimeoutOrNull(viewConfiguration.doubleTapTimeoutMillis) { awaitFirstDown() }
        if (second == null) onTap(fraction(down.position.x))
        else if (waitForUpOrCancellation()?.also { it.consume() } != null) view.reset()
    }
}
