package io.github.liavnegev.nexus.ui

import androidx.compose.animation.core.animate
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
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
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.refresh
import io.github.liavnegev.nexus.resources.refreshing
import io.github.liavnegev.nexus.theme.nexusPalette
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

/*
 * Pull down to refresh, the one way to refresh a page by hand. Every signed-in page sits in one
 * PullRefresh (ModuleScaffold, Home, Settings), so no page has its own. While the finger pulls,
 * the N draws itself with the pull; letting go past the threshold runs the app-wide refresh and
 * the looping N covers the page until the new data is in. The silent refreshes show nothing.
 */

/**
 * How far the page is pulled. The indicator follows at half the finger's speed; [release] says
 * whether the pull was long enough. No Compose UI here, so it is unit-tested.
 */
internal class PullState(private val thresholdPx: Float) {
    var pulledPx by mutableFloatStateOf(0f)
        private set
    private var held = false
    val progress: Float get() = (pulledPx / thresholdPx).coerceIn(0f, 1f)

    /** The finger moves down with nothing left to scroll: takes all of [dy]. */
    fun pull(dy: Float): Float {
        if (dy <= 0f) return 0f
        held = true
        pulledPx = (pulledPx + dy * DRAG).coerceAtMost(thresholdPx * MAX_PULL)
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
        return pulledPx >= thresholdPx
    }

    /** One step of the indicator's way back; a new pull takes over from it. */
    fun retractTo(px: Float) { if (!held) pulledPx = px.coerceAtLeast(0f) }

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
    val threshold = with(LocalDensity.current) { 80.dp.toPx() }
    val state = remember(threshold) { PullState(threshold) }
    val scope = rememberCoroutineScope()
    val connection = remember(state, app) {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource) =
                if (source == NestedScrollSource.UserInput) Offset(0f, state.giveBack(available.y)) else Offset.Zero

            // Only a finger pulls: a fling that reaches the top must not refresh.
            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource) =
                if (source == NestedScrollSource.UserInput && !app.refreshing) Offset(0f, state.pull(available.y)) else Offset.Zero

            // The end of a pull is not a fling of the list under it.
            override suspend fun onPreFling(available: Velocity) = if (state.pulledPx > 0f) available else Velocity.Zero
        }
    }
    CompositionLocalProvider(LocalRefreshTick provides app.refreshTick) {
        Box(
            modifier.clipToBounds()
                // The release is read from the pointer itself, so a pull also ends when the list
                // under the finger was replaced meanwhile (first load finished).
                .pointerInput(state) {
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                        do { val e = awaitPointerEvent(PointerEventPass.Final) } while (e.changes.any { it.pressed })
                        if (state.release()) { state.retractTo(0f); app.refreshAll(manual = true) }
                        else if (state.pulledPx > 0f) scope.launch { animate(state.pulledPx, 0f) { v, _ -> state.retractTo(v) } }
                    }
                }
                .nestedScroll(connection)
                // Pulls that start where nothing scrolls: tab rows, short or empty pages.
                .draggable(
                    rememberDraggableState { dy -> if (dy < 0f) state.giveBack(dy) else if (!app.refreshing) state.pull(dy) },
                    Orientation.Vertical,
                ),
        ) {
            content()
            if (app.refreshing) RefreshCover() else if (state.pulledPx > 0f) PullIndicator(state)
        }
    }
}

/** The N on a small disc that comes down with the finger and draws itself; whole = let go to refresh. */
@Composable
private fun BoxScope.PullIndicator(state: PullState) {
    val p = nexusPalette()
    Box(
        Modifier.align(Alignment.TopCenter)
            .graphicsLayer { translationY = state.pulledPx - size.height; alpha = (state.progress * 2f).coerceAtMost(1f) }
            .size(56.dp).background(p.surface, CircleShape).border(1.dp, p.border, CircleShape)
            .clearAndSetSemantics {},
        contentAlignment = Alignment.Center,
    ) {
        NexusMarkFrame(36.dp, markInk(), line = { i -> 0f to (state.progress * 3f - i).coerceIn(0f, 1f) }, node = { 1f })
    }
}

/** A manual refresh: the page loader over the page (still visible behind) until the new data is in. */
@Composable
private fun RefreshCover() {
    val label = stringResource(Res.string.refreshing)
    Box(
        Modifier.fillMaxSize().background(nexusPalette().bg.copy(alpha = 0.7f))
            .semantics { contentDescription = label; liveRegion = LiveRegionMode.Polite },
        contentAlignment = Alignment.Center,
    ) { PageLoaderMark() }
}

/** Refresh for screen readers, who cannot pull: an action on the page's title ("Refresh" in the TalkBack menu). */
@Composable
fun Modifier.refreshAction(app: AppController): Modifier {
    val label = stringResource(Res.string.refresh)
    return semantics(mergeDescendants = true) {
        customActions = listOf(CustomAccessibilityAction(label) { app.refreshAll(manual = true); true })
    }
}
