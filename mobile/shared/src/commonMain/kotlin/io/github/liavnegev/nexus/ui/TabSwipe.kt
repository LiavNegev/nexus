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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.AwaitPointerEventScope
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerId
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.positionChangeIgnoreConsumed
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.input.pointer.util.addPointerInputChange
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.data.NavBar
import io.github.liavnegev.nexus.data.NavItem
import io.github.liavnegev.nexus.data.NavPrefs
import io.github.liavnegev.nexus.ui.modules.Destination
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.sign

/*
 * Swiping sideways between the bottom bar's pages. The bar runs right to left, its first
 * page on the far right, in every language, so the next page is always on the LEFT: the finger moving right
 * brings it in, in Hebrew and in English alike.
 *
 * Whatever is under the finger goes first: a chart, a slider or a sideways list that uses the
 * drag consumes it, and a consumed drag never becomes a page swipe. This is a plain pointer
 * handler, not a scroll container, so what is left over at the end of a sideways list has nowhere
 * to go and cannot turn the page.
 */

private fun NavItem.screen(): Screen = when (this) {
    NavItem.HOME -> Screen.Home
    NavItem.CALENDAR -> Screen.Module(Destination.CALENDAR)
    NavItem.TASKS -> Screen.Module(Destination.TASKS)
    NavItem.FINANCE -> Screen.Module(Destination.FINANCE)
    NavItem.NUTRITION -> Screen.Module(Destination.NUTRITION)
    NavItem.SHOPPING -> Screen.Module(Destination.SHOPPING)
    NavItem.SERVER -> Screen.Module(Destination.SERVER)
    NavItem.APPS -> Screen.Module(Destination.APPS)
    NavItem.SMART_HOME -> Screen.Module(Destination.SMART_HOME)
    NavItem.PRINTER -> Screen.Module(Destination.PRINTER)
    NavItem.SHARED -> Screen.Module(Destination.SHARED)
    NavItem.ADMIN -> Screen.Module(Destination.ADMIN)
    NavItem.SETTINGS -> Screen.Settings
}

/**
 * The bar's pages in the user's order. Until the server has said which items this user has (first
 * start, or an older server) they follow from the [active] modules and the role; before /modules
 * has answered (null), every module page the role allows is there.
 */
internal fun tabScreens(bar: NavBar?, active: List<String>?, isAdmin: Boolean): List<Screen> {
    val available = bar?.available ?: NavItem.entries.filter { item ->
        val page = (item.screen() as? Screen.Module)?.destination
        val on = page?.moduleId == null || active == null || page.moduleId in active
        on && (page?.adminOnly != true || isAdmin)
    }.toSet()
    return (bar?.prefs ?: NavPrefs()).visible(available).map { it.screen() }
}

/**
 * The open page's place among [tabs], or -1 when it does not swipe: a page inside Settings, a
 * container's or an app's own page, a shared item, a page that is hidden from the bar, and any
 * page opened from inside another one (it has a back arrow). Home is always the first of
 * [backStack], also when it is hidden or somewhere else in the bar: Back ends there.
 */
internal fun swipeIndex(tabs: List<Screen>, backStack: List<Screen>): Int =
    if (backStack.size > 2 || backStack.firstOrNull() != Screen.Home) -1 else tabs.indexOf(backStack.last())

/**
 * The pages a swipe moves over: the tabs. On a Home hidden from the bar (Back still ends there) it
 * is the page before the first tab, or a sideways swipe there would count as a tap on a card.
 */
internal fun pagesToSwipe(tabs: List<Screen>, current: Screen): List<Screen> =
    if (current == Screen.Home && Screen.Home !in tabs) listOf<Screen>(Screen.Home) + tabs else tabs

/** Which neighbour a sideways move shows: right (positive) = the next tab, which is on the left. */
internal fun tabStep(dx: Float): Int = sign(dx).toInt()

/** A finger that lands in the system's back-gesture strips belongs to the system. */
internal fun inBackGestureZone(x: Float, windowWidth: Int, left: Int, right: Int): Boolean = x < left || x >= windowWidth - right

/**
 * Where the finger let go: how many tabs to move (-1, 0, 1). A flick decides by its direction, a
 * slow drag by half the page. A page thrown back to its place may overshoot it by a little; that
 * is not a flick to the other side, so a flick needs a twentieth of the page.
 */
internal fun settleStep(offset: Float, width: Int, velocity: Float, flick: Float): Int = when {
    abs(offset) < width / 20f -> 0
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
 * Tells a list that scrolls up and down from everything else that can take a finger (a chart, a
 * slider, a sideways list). A quick slanted flick crosses the touch slop on both axes in one
 * event, and the list, being under the finger, takes it even when the move is clearly sideways.
 */
private class ListWatch : NestedScrollConnection {
    /** An up-and-down list took this touch. */
    var scrolled = false
    /** The page swipe has it now: the list must not move any more. */
    var stopped = false

    override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
        if (source != NestedScrollSource.UserInput) return Offset.Zero
        if (available.x == 0f && available.y != 0f) scrolled = true
        return if (stopped) available else Offset.Zero
    }
    override suspend fun onPreFling(available: Velocity) = if (stopped) available else Velocity.Zero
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

    val list = remember { ListWatch() }
    Box(
        Modifier.fillMaxSize().clipToBounds().nestedScroll(list)
            .onGloballyPositioned { left = it.positionInWindow().x; swipe.widthPx = it.size.width }
            .pointerInput(app, swipe) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    list.scrolled = false; list.stopped = false
                    if (!mayStart(down.position.x)) return@awaitEachGesture
                    val from = app.screen
                    val at = swipeIndex(pages, app.backStack)
                    if (at < 0) return@awaitEachGesture
                    val hasPrevious = at > 0
                    val hasNext = at < pages.lastIndex
                    // Measured from the touch on: a quick flick may be over within one or two events.
                    val speed = VelocityTracker().apply { addPointerInputChange(down) }
                    val over = awaitSidewaysDrag(down.id, speed, listTook = { list.scrolled }) { dx ->
                        // Nothing on that side (and not catching a page still on its way): not a swipe.
                        swipe.offsetOf(from) != 0f || (if (dx > 0f) hasNext else hasPrevious)
                    } ?: return@awaitEachGesture

                    list.stopped = true
                    // The page coming in reads what is already in memory, as when its tab is tapped.
                    app.repository?.markEntry()
                    swipe.grab(from)
                    swipe.dragBy(over, hasPrevious, hasNext)
                    val velocity = followFinger(down.id, speed) { dx -> swipe.dragBy(dx, hasPrevious, hasNext) }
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
 * took it, a second finger is down (a pinch), or the side is not [wanted]. A list that took a mostly sideways move
 * ([listTook], see [ListWatch]) has to give it back.
 */
private suspend fun AwaitPointerEventScope.awaitSidewaysDrag(id: PointerId, speed: VelocityTracker, listTook: () -> Boolean, wanted: (Float) -> Boolean): Float? {
    val slop = viewConfiguration.touchSlop
    var moved = Offset.Zero
    var takenFor = 0
    while (true) {
        val event = awaitPointerEvent() // the Main pass: children have had their say
        val change = event.changes.firstOrNull { it.id == id } ?: return null
        if (!change.pressed || event.changes.count { it.pressed } > 1) return null
        speed.addPointerInputChange(change)
        moved += change.positionChangeIgnoreConsumed()
        if (change.isConsumed) {
            // The list reports its scroll a moment after taking the finger, so look at one more event.
            if (abs(moved.x) <= abs(moved.y) || ++takenFor > 2) return null
            if (!listTook()) continue
        } else {
            if (takenFor > 0) return null
            if (abs(moved.x) <= slop && abs(moved.y) <= slop) continue
            if (abs(moved.x) <= abs(moved.y)) return null
        }
        if (!wanted(moved.x)) return null
        change.consume()
        return moved.x - sign(moved.x) * slop
    }
}

/** Follows the finger until it is up; its sideways speed then, or null when the system took it away. */
private suspend fun AwaitPointerEventScope.followFinger(id: PointerId, speed: VelocityTracker, onMove: (Float) -> Unit): Float? {
    while (true) {
        // The Initial pass, before the page: a list must not start to scroll in the middle of a swipe.
        val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == id } ?: return null
        if (!change.pressed && change.isConsumed) return null
        speed.addPointerInputChange(change)
        onMove(change.positionChange().x)
        change.consume()
        if (!change.pressed) return speed.calculateVelocity().x
    }
}
