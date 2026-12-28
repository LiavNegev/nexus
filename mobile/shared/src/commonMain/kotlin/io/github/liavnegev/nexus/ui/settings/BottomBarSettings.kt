package io.github.liavnegev.nexus.ui.settings

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.data.NavItem
import io.github.liavnegev.nexus.data.NavPrefs
import io.github.liavnegev.nexus.data.dropIndex
import io.github.liavnegev.nexus.platform.rememberThresholdTick
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.ui.PageTopBar
import io.github.liavnegev.nexus.ui.PullRefresh
import io.github.liavnegev.nexus.ui.destinationLabel
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.FitText
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.NxSwitch
import io.github.liavnegev.nexus.ui.kit.destinationIcon
import io.github.liavnegev.nexus.ui.modules.Destination
import io.github.liavnegev.nexus.ui.modules.shared.ErrorLine
import io.github.liavnegev.nexus.ui.refreshAction
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

/*
 * Settings > Bottom bar (ADR-029): which pages are in the bar and in what order, by dragging or
 * with the arrows. The real bar under this page follows every change at once.
 */

private fun page(item: NavItem): Destination? = when (item) {
    NavItem.HOME, NavItem.SETTINGS -> null
    NavItem.SHARED -> Destination.SHARED
    NavItem.ADMIN -> Destination.ADMIN
    else -> Destination.entries.first { it.moduleId == item.id }
}

@Composable
private fun label(item: NavItem): String = stringResource(
    when (item) {
        NavItem.HOME -> Res.string.home_title
        NavItem.SETTINGS -> Res.string.settings_title
        else -> destinationLabel(page(item)!!)
    },
)

private fun icon(item: NavItem) = when (item) {
    NavItem.HOME -> Lucide.LayoutDashboard
    NavItem.SETTINGS -> Lucide.Settings
    else -> destinationIcon(page(item)!!)
}

@Composable
fun BottomBarSettingsScreen(app: AppController) {
    val doc = app.navBar
    val scroll = rememberScrollState()
    var viewport by remember { mutableStateOf<LayoutCoordinates?>(null) }
    Column(Modifier.fillMaxSize()) {
        PageTopBar(stringResource(Res.string.navbar_title), onBack = { app.back() }, titleModifier = Modifier.refreshAction(app))
        PullRefresh(app, Modifier.weight(1f)) {
            OnAppRefresh { doc?.refresh() }
            Column(
                Modifier.fillMaxSize().onGloballyPositioned { viewport = it }.verticalScroll(scroll).padding(NexusSpace.lg),
                verticalArrangement = Arrangement.spacedBy(NexusSpace.lg),
            ) {
                val bar = doc?.value ?: return@Column
                MutedText(stringResource(Res.string.navbar_hint))
                if (doc.saveFailed) ErrorLine(stringResource(Res.string.pref_save_failed))
                fun change(prefs: NavPrefs) = doc.change(bar.copy(prefs = prefs))
                BarItems(bar.prefs, bar.available, scroll, { viewport }, ::change)
                NxButton(
                    stringResource(Res.string.navbar_restore), onClick = { change(NavPrefs()) },
                    variant = NxButtonVariant.Outline, icon = Lucide.RotateCw, enabled = !bar.prefs.isDefault, fullWidth = true,
                )
            }
        }
    }
}

private val ROW = 56.dp
/** A finger this near the top or bottom edge scrolls the list under it. */
private val EDGE = 72.dp

@Composable
private fun BarItems(prefs: NavPrefs, available: Set<NavItem>, scroll: ScrollState, viewport: () -> LayoutCoordinates?, onChange: (NavPrefs) -> Unit) {
    val items = prefs.listed(available)
    val current by rememberUpdatedState(items)
    val change by rememberUpdatedState { from: Int, to: Int -> onChange(prefs.moved(available, from, to)) }
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val rowPx = with(density) { ROW.roundToPx() }
    val edgePx = with(density) { EDGE.toPx() }
    val tick = rememberThresholdTick()

    // The list keeps its order while a row is dragged: the row follows the finger and the others
    // make room for it. The new order is saved once, when the finger is up.
    var dragged by remember { mutableStateOf<NavItem?>(null) }
    val offset = remember { Animatable(0f) }
    var fingerY by remember { mutableFloatStateOf(0f) } // in the window
    val from = dragged?.let { items.indexOf(it) } ?: -1
    val to = if (from < 0) -1 else dropIndex(from, offset.value, rowPx, items.size)
    LaunchedEffect(to) { if (to >= 0 && to != from) tick() }

    // Keeps scrolling while the finger rests at an edge.
    LaunchedEffect(dragged) {
        while (dragged != null) {
            withFrameNanos { }
            val view = viewport()?.takeIf { it.isAttached }?.boundsInWindow() ?: continue
            val speed = when {
                fingerY < view.top + edgePx -> (fingerY - view.top - edgePx) / edgePx
                fingerY > view.bottom - edgePx -> (fingerY - view.bottom + edgePx) / edgePx
                else -> 0f
            }.coerceIn(-1f, 1f)
            if (speed == 0f) continue
            val before = scroll.value
            scroll.scrollTo((before + speed * rowPx / 5).toInt())
            offset.snapTo(offset.value + scroll.value - before)
        }
    }

    NxCard(padding = PaddingValues(vertical = NexusSpace.xs), spacing = 0.dp) {
        items.forEachIndexed { index, item ->
            key(item) {
                val held = dragged == item
                val room by animateFloatAsState(
                    when {
                        from < 0 || held -> 0f
                        index in (from + 1)..to -> -rowPx.toFloat()
                        index in to..<from -> rowPx.toFloat()
                        else -> 0f
                    },
                    // The drop puts every row in its new place itself; an animation would show the move twice.
                    if (from < 0) snap() else spring(),
                )
                var handle by remember { mutableStateOf<LayoutCoordinates?>(null) }
                BarItemRow(
                    item, hidden = item in prefs.hidden, first = index == 0, last = index == items.lastIndex, held = held,
                    onMove = { step -> change(index, index + step) },
                    onShow = { show -> onChange(prefs.withHidden(item, !show)) },
                    modifier = Modifier.zIndex(if (held) 1f else 0f).graphicsLayer { translationY = if (held) offset.value else room },
                    handle = Modifier.onGloballyPositioned { handle = it }.pointerInput(item) {
                        fun drop() {
                            if (dragged != item) return
                            scope.launch {
                                val start = current.indexOf(item)
                                val end = dropIndex(start, offset.value, rowPx, current.size)
                                offset.animateTo((end - start) * rowPx.toFloat())
                                if (end != start) change(start, end)
                                dragged = null
                                offset.snapTo(0f)
                            }
                        }
                        // It takes every move, sideways too, so neither the page nor the list moves along.
                        detectDragGestures(
                            onDragStart = { at ->
                                if (dragged == null) {
                                    dragged = item
                                    fingerY = (handle?.positionInWindow()?.y ?: 0f) + at.y
                                }
                            },
                            onDragEnd = ::drop,
                            onDragCancel = ::drop,
                        ) { moved, by ->
                            moved.consume()
                            if (dragged == item) {
                                fingerY += by.y
                                scope.launch { offset.snapTo(offset.value + by.y) }
                            }
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun BarItemRow(
    item: NavItem, hidden: Boolean, first: Boolean, last: Boolean, held: Boolean,
    onMove: (Int) -> Unit, onShow: (Boolean) -> Unit, modifier: Modifier, handle: Modifier,
) {
    val p = nexusPalette()
    val name = label(item)
    val up = stringResource(Res.string.navbar_move_earlier, name)
    val down = stringResource(Res.string.navbar_move_later, name)
    val shape = RoundedCornerShape(NexusRadius.lg)
    Row(
        modifier.fillMaxWidth().height(ROW)
            .then(if (held) Modifier.shadow(8.dp, shape).background(p.surface2, shape) else Modifier)
            .padding(end = NexusSpace.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val drag = stringResource(Res.string.navbar_drag, name)
        Box(
            handle.size(44.dp).semantics {
                contentDescription = drag
                // For a screen reader, which cannot drag.
                customActions = listOfNotNull(
                    if (first) null else CustomAccessibilityAction(up) { onMove(-1); true },
                    if (last) null else CustomAccessibilityAction(down) { onMove(1); true },
                )
            },
            contentAlignment = Alignment.Center,
        ) { Icon(Lucide.GripVertical, contentDescription = null, tint = p.muted, modifier = Modifier.size(20.dp)) }
        Row(
            Modifier.weight(1f).alpha(if (hidden) 0.55f else 1f).padding(horizontal = NexusSpace.xs),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm),
        ) {
            Icon(icon(item), contentDescription = null, tint = p.muted, modifier = Modifier.size(20.dp))
            FitText(name, MaterialTheme.typography.bodyLarge)
        }
        NxIconButton(Lucide.ChevronUp, up, onClick = { onMove(-1) }, enabled = !first, modifier = Modifier.width(36.dp))
        NxIconButton(Lucide.ChevronDown, down, onClick = { onMove(1) }, enabled = !last, modifier = Modifier.width(36.dp).padding(end = 0.dp))
        Box(Modifier.width(56.dp), contentAlignment = Alignment.CenterEnd) {
            if (item.locked) {
                val always = stringResource(Res.string.navbar_always_shown)
                Icon(Lucide.Lock, contentDescription = always, tint = p.muted, modifier = Modifier.padding(end = 16.dp).size(18.dp))
            } else {
                val show = stringResource(Res.string.navbar_show, name)
                NxSwitch(!hidden, onShow, Modifier.semantics { contentDescription = show })
            }
        }
    }
}
