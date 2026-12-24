package io.github.liavnegev.nexus.ui

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.spring
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.systemGestures
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.AwaitPointerEventScope
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerId
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.input.pointer.util.addPointerInputChange
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.ui.modules.Destination
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.sign

/*
 * Swiping sideways between the bottom bar's pages. The bar runs right to left with Home on the
 * far right in every language, so the next page is always on the LEFT: the finger moving right
 * brings it in, in Hebrew and in English alike.
 *
 * Whatever is under the finger goes first: a chart, a slider or a sideways list that uses the
 * drag consumes it, and a consumed drag never becomes a page swipe. This is a plain pointer
 * handler, not a scroll container, so what is left over at the end of a sideways list has nowhere
 * to go and cannot turn the page.
 */

/** The web's menu groups (app-shell.tsx GROUPS): "life" then "lab"; anything else after them. */
private val TAB_ORDER = listOf("calendar", "tasks", "finance", "nutrition", "shopping", "server", "apps", "smartHome", "printer")

/**
 * The bar's pages in the web's order: Home, the [active] modules by the web's groups, then Admin
 * for admins. Before /modules has answered (null), every module page the role allows is there.
 */
internal fun tabScreens(active: List<String>?, isAdmin: Boolean): List<Screen> {
    val ids = active ?: Destination.entries.mapNotNull { it.moduleId }
    val modulePages = ids.sortedBy { id -> TAB_ORDER.indexOf(id).let { if (it < 0) Int.MAX_VALUE else it } }
        .mapNotNull { id -> Destination.entries.firstOrNull { it.moduleId == id } }
        .filter { !it.adminOnly || isAdmin }
    return listOf(Screen.Home) + (modulePages + listOfNotNull(Destination.ADMIN.takeIf { isAdmin })).map { Screen.Module(it) }
}

/**
 * The open page's place among [tabs], or -1 when it does not swipe: Settings, a container's or an
 * app's own page, a shared item, and any page opened from inside another one (it has a back arrow).
 */
internal fun swipeIndex(tabs: List<Screen>, backStack: List<Screen>): Int =
    if (backStack.size > 2 || backStack.firstOrNull() != Screen.Home) -1 else tabs.indexOf(backStack.last())

/** Which neighbour a sideways move shows: right (positive) = the next tab, which is on the left. */
internal fun tabStep(dx: Float): Int = sign(dx).toInt()

/** A finger that lands in the system's back-gesture strips belongs to the system. */
internal fun inBackGestureZone(x: Float, windowWidth: Int, left: Int, right: Int): Boolean = x < left || x >= windowWidth - right

/** Where the finger let go: how many tabs to move (-1, 0, 1). A flick decides by its direction, a slow drag by half the page. */
internal fun settleStep(offset: Float, width: Int, velocity: Float, flick: Float): Int = when {
    offset == 0f -> 0
    abs(velocity) >= flick -> if (sign(velocity) == sign(offset)) tabStep(offset) else 0
    else -> if (abs(offset) > width / 2f) tabStep(offset) else 0
}

/** The nearest bar scroll that shows the whole of tab [position] (a fraction while swiping); five tabs fit. */
internal fun barScrollFor(position: Float, scroll: Int, tabPx: Int): Int {
    val start = (position * tabPx).toInt()
    return scroll.coerceIn((start - 4 * tabPx).coerceAtLeast(0), start.coerceAtLeast(0))
}

/** How far the open page is moved sideways; the bar's highlight reads it too. */
class TabSwipeState {
    /** The page [offsetPx] is about: a page opened any other way meanwhile starts in place. */
    private var page: Screen? by mutableStateOf(null)
    private var offsetPx by mutableFloatStateOf(0f)
    internal var widthPx by mutableIntStateOf(0)
    private var settling: Job? = null

    fun offsetOf(current: Screen): Float = if (current == page) offsetPx else 0f
    /** Same in pages: +1 = the next tab's page is fully in. */
    fun fractionOf(current: Screen): Float = if (widthPx == 0) 0f else offsetOf(current) / widthPx

    /** A finger takes the page, also in the middle of the last swipe's animation. */
    internal fun grab(current: Screen) {
        settling?.cancel()
        offsetPx = offsetOf(current)
        page = current
    }

    internal fun dragBy(dx: Float, hasPrevious: Boolean, hasNext: Boolean) {
        offsetPx = (offsetPx + dx).coerceIn(if (hasPrevious) -widthPx.toFloat() else 0f, if (hasNext) widthPx.toFloat() else 0f)
    }

    /** The neighbour [step] away is the open page now; nothing moves on the screen. */
    internal fun rebase(to: Screen, step: Int) { page = to; offsetPx -= step * widthPx }

    /** Slides the open page into place. */
    internal fun settle(scope: kotlinx.coroutines.CoroutineScope, velocity: Float) {
        val from = offsetPx
        if (from == 0f) return
        settling = scope.launch {
            animate(from, 0f, velocity, spring(stiffness = Spring.StiffnessMediumLow, visibilityThreshold = 1f)) { v, _ ->
                // Never past its place: that would show the page on the other side for a moment.
                offsetPx = if (from > 0f) v.coerceAtLeast(0f) else v.coerceAtMost(0f)
            }
            offsetPx = 0f
        }
    }
}

/**
 * Shows the open page and, only while it is away from its place, the neighbour coming in, so no
 * other page loads or polls. The page swiped to is the same one that slid in (keyed by screen):
 * it keeps what it has loaded and where it was scrolled.
 */
@Composable
internal fun SwipePages(app: AppController, swipe: TabSwipeState, tabs: List<Screen>, page: @Composable (Screen) -> Unit) {
    val current = app.screen
    val index = swipeIndex(tabs, app.backStack)
    val side by remember(app, swipe) { derivedStateOf { tabStep(swipe.offsetOf(app.screen)) } }
    val neighbour = if (index >= 0 && side != 0) tabs.getOrNull(index + side) else null

    val scope = rememberCoroutineScope()
    val pages by rememberUpdatedState(tabs)
    val density = LocalDensity.current
    val direction = LocalLayoutDirection.current
    val ime = WindowInsets.ime
    val gestures = WindowInsets.systemGestures
    val window = LocalWindowInfo.current
    var left by remember { mutableFloatStateOf(0f) }
    // While typing, a sideways move is about the text, and turning the page would lose it.
    val mayStart by rememberUpdatedState { x: Float ->
        ime.getBottom(density) == 0 &&
            !inBackGestureZone(left + x, window.containerSize.width, gestures.getLeft(density, direction), gestures.getRight(density, direction))
    }

    Box(
        Modifier.fillMaxSize().clipToBounds()
            .onGloballyPositioned { left = it.positionInWindow().x; swipe.widthPx = it.size.width }
            .pointerInput(app, swipe) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    if (!mayStart(down.position.x)) return@awaitEachGesture
                    val over = awaitSidewaysDrag(down.id) ?: return@awaitEachGesture
                    val from = app.screen
                    val at = swipeIndex(pages, app.backStack)
                    if (at < 0) return@awaitEachGesture
                    val hasPrevious = at > 0
                    val hasNext = at < pages.lastIndex
                    // Nothing on that side (and not catching a page still on its way): not a swipe.
                    if (swipe.offsetOf(from) == 0f && !(if (over > 0f) hasNext else hasPrevious)) return@awaitEachGesture

                    // The page coming in reads what is already in memory, as when its tab is tapped.
                    app.repository?.markEntry()
                    swipe.grab(from)
                    swipe.dragBy(over, hasPrevious, hasNext)
                    val velocity = followFinger(down.id) { dx -> swipe.dragBy(dx, hasPrevious, hasNext) }
                    if (app.screen != from) return@awaitEachGesture // something else opened meanwhile
                    // null: the system took the finger (its back gesture), so the page goes back.
                    val step = if (velocity == null) 0 else settleStep(swipe.offsetOf(from), swipe.widthPx, velocity, FLICK.toPx())
                    val to = pages.getOrNull(at + step)
                    if (step != 0 && to != null) { app.openTab(to); swipe.rebase(to, step) }
                    swipe.settle(scope, velocity ?: 0f)
                }
            },
    ) {
        listOfNotNull(current, neighbour).forEach { s ->
            key(s) {
                val away = if (s == current) 0 else side
                Box(Modifier.fillMaxSize().graphicsLayer { translationX = swipe.offsetOf(app.screen) - away * size.width }) { page(s) }
            }
        }
    }
}

private val FLICK = 400.dp

/**
 * Waits until the finger has clearly moved sideways and nothing under it wanted the move. Returns
 * how far it is past the touch slop, or null: the finger is up, the move is up or down, a child
 * took it, or a second finger is down (a pinch).
 */
private suspend fun AwaitPointerEventScope.awaitSidewaysDrag(id: PointerId): Float? {
    val slop = viewConfiguration.touchSlop
    var dx = 0f
    var dy = 0f
    while (true) {
        val event = awaitPointerEvent() // the Main pass: children have had their say
        val change = event.changes.firstOrNull { it.id == id } ?: return null
        if (change.isConsumed || !change.pressed || event.changes.count { it.pressed } > 1) return null
        dx += change.positionChange().x
        dy += change.positionChange().y
        if (abs(dx) <= slop && abs(dy) <= slop) continue
        if (abs(dx) <= abs(dy)) return null
        change.consume()
        return dx - sign(dx) * slop
    }
}

/** Follows the finger until it is up; its sideways speed then, or null when the system took it away. */
private suspend fun AwaitPointerEventScope.followFinger(id: PointerId, onMove: (Float) -> Unit): Float? {
    val speed = VelocityTracker()
    while (true) {
        // The Initial pass, before the page: a list must not start to scroll in the middle of a swipe.
        val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == id } ?: return null
        if (!change.pressed) return if (change.isConsumed) null else { change.consume(); speed.calculateVelocity().x }
        speed.addPointerInputChange(change)
        onMove(change.positionChange().x)
        change.consume()
    }
}
