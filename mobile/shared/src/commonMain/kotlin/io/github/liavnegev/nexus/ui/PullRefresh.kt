package io.github.liavnegev.nexus.ui

import androidx.compose.animation.core.animate
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.platform.rememberThresholdTick
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.refresh
import io.github.liavnegev.nexus.resources.refreshing
import io.github.liavnegev.nexus.theme.nexusPalette
import org.jetbrains.compose.resources.stringResource

/*
 * Pull down to refresh, the one way to refresh a page by hand. Every signed-in page sits in one
 * PullRefresh (ModuleScaffold, Home, Settings and its pages), so no page has its own. The standard
 * Material spinner comes down with the finger, the phone ticks once when the pull is long enough,
 * and letting go then runs the app-wide refresh: the spinner turns at the top and the page loader
 * (the looping N) covers the page, which stays visible behind it, until the new data is in. The
 * silent refreshes show nothing. PullRefreshTest checks all three. The pull itself is ours and not
 * Material's PullToRefreshBox, which only works where something scrolls (not on tab rows or on
 * short and empty pages).
 */

/**
 * How far the page is pulled. The indicator follows at half the finger's speed; [release] says
 * whether the pull was long enough. [onThreshold] is called once per pull, the first time it is
 * long enough: going back and forth around the threshold with the finger down does not repeat it.
 * No Compose UI here, so it is unit-tested.
 */
internal class PullState(val thresholdPx: Float, private val onThreshold: () -> Unit = {}) {
    var pulledPx by mutableFloatStateOf(0f)
        private set
    private var held = false
    private var told = false

    /** The finger moves down with nothing left to scroll: takes all of [dy]. */
    fun pull(dy: Float): Float {
        if (dy <= 0f) return 0f
        held = true
        pulledPx = (pulledPx + dy * DRAG).coerceAtMost(thresholdPx * MAX_PULL)
        if (!told && pulledPx >= thresholdPx) { told = true; onThreshold() }
        return dy
    }

    /** The finger moves back up: takes the pull back first, the rest of [dy] scrolls the page. */
    fun giveBack(dy: Float): Float {
        if (dy >= 0f || pulledPx <= 0f) return 0f
        val taken = maxOf(dy, -pulledPx / DRAG)
        pulledPx = (pulledPx + taken * DRAG).coerceAtLeast(0f)
        return taken
    }

    /** The finger is up. True once per pull, when it went past the threshold. */
    fun release(): Boolean {
        if (!held) return false
        held = false
        told = false
        return pulledPx >= thresholdPx
    }

    /** One step of the indicator's own way, back up or to its place while refreshing; a new pull takes over from it. */
    fun moveTo(px: Float) { if (!held) pulledPx = px.coerceAtLeast(0f) }

    private companion object {
        const val DRAG = 0.5f
        const val MAX_PULL = 1.4f
    }
}

/** [AppController.refreshTick] of the page around, for parts that load their own data. */
private val LocalRefreshTick = compositionLocalOf { 0 }

/**
 * Runs [reload] on every app-wide refresh (pull, 5 minutes, back from away, server back) after
 * this part of the page opened. For anything inside a page that loads its own data (an inner
 * tab, a chart); it should keep the old data on screen while it loads.
 */
@Composable
fun OnAppRefresh(reload: suspend () -> Unit) {
    val tick = LocalRefreshTick.current
    // A refresh that happened before this opened is not its to repeat.
    val openedAt = remember { tick }
    val run by rememberUpdatedState(reload)
    LaunchedEffect(tick) { if (tick != openedAt) run() }
}

@Composable
fun PullRefresh(app: AppController, modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
    CompositionLocalProvider(LocalRefreshTick provides app.refreshTick) {
        PullRefreshBox({ app.refreshing }, { app.refreshAll(manual = true) }, modifier, content)
    }
}

/** [PullRefresh] without the app around it, so it can be tested. [refreshing] is read at each touch, not once per frame. */
@Composable
internal fun PullRefreshBox(refreshing: () -> Boolean, onRefresh: () -> Unit, modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
    val busy by rememberUpdatedState(refreshing)
    val refresh by rememberUpdatedState(onRefresh)
    val threshold = with(LocalDensity.current) { 80.dp.toPx() }
    val tick = rememberThresholdTick()
    val state = remember(threshold, tick) { PullState(threshold, tick) }
    // Bumped by every release, so the spinner also goes back after a pull that was too short.
    var releases by remember { mutableIntStateOf(0) }
    LaunchedEffect(state, busy(), releases) {
        val rest = if (busy()) state.thresholdPx else 0f
        if (state.pulledPx != rest) animate(state.pulledPx, rest) { v, _ -> state.moveTo(v) }
    }
    val connection = remember(state) {
        object : NestedScrollConnection {
            // While refreshing the spinner stays in its place and the page scrolls as usual.
            override fun onPreScroll(available: Offset, source: NestedScrollSource) =
                if (source == NestedScrollSource.UserInput && !busy()) Offset(0f, state.giveBack(available.y)) else Offset.Zero

            // Only a finger pulls: a fling that reaches the top must not refresh.
            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource) =
                if (source == NestedScrollSource.UserInput && !busy()) Offset(0f, state.pull(available.y)) else Offset.Zero

            // The end of a pull is not a fling of the list under it.
            override suspend fun onPreFling(available: Velocity) = if (state.pulledPx > 0f && !busy()) available else Velocity.Zero
        }
    }
    Box(
        modifier.clipToBounds()
            // The release is read from the pointer itself, so a pull also ends when the list
            // under the finger was replaced meanwhile (first load finished).
            .pointerInput(state) {
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    do { val e = awaitPointerEvent(PointerEventPass.Final) } while (e.changes.any { it.pressed })
                    if (state.release()) refresh()
                    releases++
                }
            }
            .nestedScroll(connection)
            // Pulls that start where nothing scrolls: tab rows, short or empty pages.
            .draggable(
                rememberDraggableState { dy -> if (!busy()) { if (dy < 0f) state.giveBack(dy) else state.pull(dy) } },
                Orientation.Vertical,
            ),
    ) {
        content()
        if (busy()) RefreshCover()
        RefreshSpinner(state, busy())
    }
}

/** A manual refresh: the page loader over the page (still visible behind) until the new data is in. The spinner speaks for both. */
@Composable
private fun RefreshCover() {
    Box(
        Modifier.fillMaxSize().background(nexusPalette().bg.copy(alpha = 0.7f)).testTag(REFRESH_COVER_TAG),
        contentAlignment = Alignment.Center,
    ) { PageLoaderMark() }
}

internal const val REFRESH_COVER_TAG = "refresh-cover"

/** Android's standard spinner: it fills with the pull and turns while [refreshing], which screen readers hear. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BoxScope.RefreshSpinner(state: PullState, refreshing: Boolean) {
    val shown by remember(state) { derivedStateOf { state.pulledPx > 0f } }
    if (!shown && !refreshing) return
    val label = stringResource(Res.string.refreshing)
    val position = remember(state) {
        // PullState moves the indicator; Material only reads where it is.
        object : PullToRefreshState {
            override val distanceFraction get() = state.pulledPx / state.thresholdPx
            override val isAnimating get() = false
            override suspend fun animateToThreshold() = state.moveTo(state.thresholdPx)
            override suspend fun animateToHidden() = state.moveTo(0f)
            override suspend fun snapTo(targetValue: Float) = state.moveTo(targetValue * state.thresholdPx)
        }
    }
    PullToRefreshDefaults.Indicator(
        position, refreshing,
        Modifier.align(Alignment.TopCenter).clearAndSetSemantics {
            if (refreshing) { contentDescription = label; liveRegion = LiveRegionMode.Polite }
        },
    )
}

/** Refresh for screen readers, who cannot pull: an action on the page's title ("Refresh" in the TalkBack menu). */
@Composable
fun Modifier.refreshAction(app: AppController): Modifier {
    val label = stringResource(Res.string.refresh)
    return semantics(mergeDescendants = true) {
        customActions = listOf(CustomAccessibilityAction(label) { app.refreshAll(manual = true); true })
    }
}
