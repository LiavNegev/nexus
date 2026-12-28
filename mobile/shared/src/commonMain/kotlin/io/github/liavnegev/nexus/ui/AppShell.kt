package io.github.liavnegev.nexus.ui

import io.github.liavnegev.nexus.ui.kit.FitText
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.api.models.Module
import io.github.liavnegev.nexus.data.LanguageChoice
import io.github.liavnegev.nexus.notify.ServerNotice
import io.github.liavnegev.nexus.data.ThemeChoice
import io.github.liavnegev.nexus.data.repo.NotificationsRepository
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.back
import io.github.liavnegev.nexus.resources.home_title
import io.github.liavnegev.nexus.resources.module_account
import io.github.liavnegev.nexus.resources.module_admin
import io.github.liavnegev.nexus.resources.module_apps
import io.github.liavnegev.nexus.resources.module_calendar
import io.github.liavnegev.nexus.resources.module_finance
import io.github.liavnegev.nexus.resources.module_notifications
import io.github.liavnegev.nexus.resources.module_nutrition
import io.github.liavnegev.nexus.resources.module_printer
import io.github.liavnegev.nexus.resources.module_server
import io.github.liavnegev.nexus.resources.module_shared
import io.github.liavnegev.nexus.resources.module_shopping
import io.github.liavnegev.nexus.resources.module_smartHome
import io.github.liavnegev.nexus.resources.module_tasks
import io.github.liavnegev.nexus.resources.settings_title
import io.github.liavnegev.nexus.resources.shell_account_menu
import io.github.liavnegev.nexus.resources.shell_main_nav
import io.github.liavnegev.nexus.resources.shell_switch_language
import io.github.liavnegev.nexus.resources.shell_theme_dark
import io.github.liavnegev.nexus.resources.shell_theme_light
import io.github.liavnegev.nexus.resources.shell_theme_system
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.destinationIcon
import io.github.liavnegev.nexus.ui.modules.Destination
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import kotlin.math.roundToInt
import androidx.compose.ui.platform.LocalLayoutDirection

/*
 * The app frame, like the web panel's app-shell.tsx on a phone: a top bar (the brand and icon
 * buttons on Home, back and the title inside a page) and the scrollable bottom tab bar on every
 * signed-in screen. The side menu is gone: every page is a tab, as on the web.
 */

fun destinationLabel(d: Destination): StringResource = when (d) {
    Destination.SHOPPING -> Res.string.module_shopping
    Destination.CALENDAR -> Res.string.module_calendar
    Destination.TASKS -> Res.string.module_tasks
    Destination.FINANCE -> Res.string.module_finance
    Destination.NUTRITION -> Res.string.module_nutrition
    Destination.SMART_HOME -> Res.string.module_smartHome
    Destination.PRINTER -> Res.string.module_printer
    Destination.SERVER -> Res.string.module_server
    Destination.APPS -> Res.string.module_apps
    Destination.ADMIN -> Res.string.module_admin
    Destination.NOTIFICATIONS -> Res.string.module_notifications
    Destination.SHARED -> Res.string.module_shared
    Destination.ACCOUNT -> Res.string.module_account
}

/** What the frame knows and the pages can read: the unread count for the bell. */
class ShellState {
    var unread by mutableStateOf(0)
    /** Pages that change notifications (mark read) call this so the bell updates at once. */
    var refreshUnread: () -> Unit = {}
}

val LocalShell = compositionLocalOf { ShellState() }

private const val UNREAD_POLL_MS = 60_000L

/**
 * The tab bar's own state. It is held above ProvideLanguage, which rebuilds everything under it
 * when the language changes: the bar must stay exactly where it was, with the same tabs.
 */
class TabBarState {
    val scroll = ScrollState(0)
    /** The tab the bar last scrolled to; it follows a change of page, not a rebuild. */
    internal var followed = -1
}

/** Wraps every signed-in screen: the pages above (swiped sideways, ui/TabSwipe.kt), the tab bar below. */
@Composable
fun SignedInFrame(app: AppController, bar: TabBarState, page: @Composable (Screen) -> Unit) {
    val repo = app.repository
    val scope = rememberCoroutineScope()
    val shell = remember { ShellState() }
    val swipe = remember { TabSwipeState() }
    val modules = remember(repo) { repo?.let { r -> RemoteState(scope) { r.modules() } } }
    val notifications = remember(repo) { repo?.let { r -> RemoteState(scope) { NotificationsRepository(r).list() } } }
    shell.refreshUnread = { notifications?.refresh() }
    LaunchedEffect(repo) { modules?.refresh() }
    // The bar may have been arranged on the web meanwhile.
    LaunchedEffect(app.navBar, app.refreshTick) { app.navBar?.refresh() }
    // The bell asks again every minute and whenever the page changes or refreshes, like the web's poll.
    LaunchedEffect(notifications, app.screen, app.refreshTick) {
        while (notifications != null) {
            notifications.refresh()
            delay(UNREAD_POLL_MS)
        }
    }
    shell.unread = notifications?.data?.unread ?: shell.unread
    LaunchedEffect(notifications?.data) {
        notifications?.data?.let { d -> app.notices?.onList(d.notifications.map { ServerNotice(it.id, it.kind, it.params, it.link, it.readAt, it.createdAt, it.key) }) }
    }

    LaunchedEffect(modules?.data) { modules?.data?.let { data -> app.activeModules = data.modules.filter { it.status == Module.Status.ACTIVE }.map { it.id } } }
    val tabs = app.tabs
    CompositionLocalProvider(LocalShell provides shell) {
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.weight(1f).fillMaxWidth()) {
                SwipePages(app, swipe, pagesToSwipe(tabs, app.screen), page)
                // Every screen loads hidden under the startup splash (ui/Splash.kt).
                if (app.launching) PreloadScreens(app)
            }
            // The same arrangement in every language, the Hebrew one: Home on the far right. Only the
            // labels are translated; the pages above keep their language's direction.
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) { BottomTabBar(app, bar, tabs, swipe) }
        }
    }
}

/**
 * MobileBar + TabLink from app-shell.tsx: a fifth of the screen per tab, the rest a swipe away;
 * the current tab is orange (`accent-ink`) with a short bar on its top edge. The highlight is one
 * piece under the tabs, so it slides along with a page swipe, and the bar scrolls to keep it in view.
 */
@Composable
private fun BottomTabBar(app: AppController, bar: TabBarState, tabs: List<Screen>, swipe: TabSwipeState) {
    val p = nexusPalette()
    // A container's or a shared item's page belongs to its module's tab.
    val index = when (val s = app.screen) {
        is Screen.Module -> tabs.indexOf(Screen.Module(s.destination))
        Screen.BottomBarSettings, Screen.NotificationSettings -> tabs.indexOf(Screen.Settings)
        else -> tabs.indexOf(s)
    }
    val navLabel = stringResource(Res.string.shell_main_nav)
    Column(Modifier.fillMaxWidth().background(p.surface).semantics { contentDescription = navLabel }) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(p.border))
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val tabWidth = maxWidth / 5
            val scroll = bar.scroll
            val tabPx = with(androidx.compose.ui.platform.LocalDensity.current) { tabWidth.roundToPx() }
            // Keep the open page's tab in view (the web does scrollIntoView on the current tab).
            LaunchedEffect(index, tabPx, tabs.size) {
                if (index == bar.followed) return@LaunchedEffect
                // After a swipe the bar is already on its way there, with the finger (below).
                if (index >= 0 && swipe.offsetOf(app.screen) == 0f) unlessInterrupted { scroll.animateScrollTo(barScrollFor(index.toFloat(), scroll.value, tabPx)) }
                bar.followed = index
            }
            val at by rememberUpdatedState(index)
            LaunchedEffect(tabPx, swipe) {
                var start: Int? = null // where the bar was when the finger took the page: a swipe that is given up returns there
                snapshotFlow { swipe.fractionOf(app.screen) }.collect { moved ->
                    if (moved == 0f || at < 0) { start = null; return@collect }
                    val from = start ?: scroll.value.also { start = it }
                    unlessInterrupted { scroll.scrollTo(barScrollFor(at + moved, from, tabPx)) }
                }
            }
            // The tab most under the highlight has its colour.
            val lit by remember(index) { derivedStateOf { if (index < 0) -1 else (index + swipe.fractionOf(app.screen)).roundToInt() } }
            Box(Modifier.horizontalScroll(scroll)) {
                if (index >= 0) {
                    Box(Modifier.matchParentSize()) {
                        Box(
                            Modifier.offset { IntOffset(((index + swipe.fractionOf(app.screen)) * tabPx).roundToInt(), 0) }
                                .width(tabWidth).fillMaxHeight().background(p.accentSoft.copy(alpha = 0.35f)),
                            contentAlignment = Alignment.TopCenter,
                        ) {
                            Box(Modifier.fillMaxWidth(0.5f).height(3.dp).background(p.accent, RoundedCornerShape(bottomStart = 3.dp, bottomEnd = 3.dp)))
                        }
                    }
                }
                Row {
                    tabs.forEachIndexed { i, tab ->
                        val (icon, label) = when (tab) {
                            is Screen.Module -> destinationIcon(tab.destination) to stringResource(destinationLabel(tab.destination))
                            Screen.Settings -> Lucide.Settings to stringResource(Res.string.settings_title)
                            else -> Lucide.LayoutDashboard to stringResource(Res.string.home_title)
                        }
                        TabButton(icon, label, selected = i == index, lit = i == lit, width = tabWidth) { app.openTab(tab) }
                    }
                }
            }
        }
    }
}

/** Runs a scroll of the bar; a finger on the bar (or the next scroll) wins over it. */
private suspend fun unlessInterrupted(scroll: suspend () -> Unit) {
    try {
        scroll()
    } catch (e: kotlinx.coroutines.CancellationException) {
        if (!currentCoroutineContext().isActive) throw e
    }
}

@Composable
private fun TabButton(icon: ImageVector, label: String, selected: Boolean, lit: Boolean, width: androidx.compose.ui.unit.Dp, onClick: () -> Unit) {
    val p = nexusPalette()
    val tint = if (lit) p.accentInk else p.muted
    Box(
        Modifier.width(width)
            .clickable(role = Role.Tab, onClick = onClick)
            .semantics { this.selected = selected },
    ) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = NexusSpace.sm),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(22.dp))
            // Shrinks rather than ending in "…": "אפליקציות" is wider than its tab with a large font.
            FitText(label, MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp), color = tint, minSize = 7.sp)
        }
    }
}

// ------------------------------------------------------------------ top bars

/** The bar every top bar sits in: surface, 64dp, a border under it (the web header). */
@Composable
private fun BarFrame(content: @Composable RowScope.() -> Unit) {
    val p = nexusPalette()
    Column(Modifier.fillMaxWidth().background(p.surface)) {
        Row(
            Modifier.fillMaxWidth().height(64.dp).padding(horizontal = NexusSpace.sm),
            verticalAlignment = Alignment.CenterVertically,
            content = content,
        )
        Box(Modifier.fillMaxWidth().height(1.dp).background(p.border))
    }
}

/**
 * Home's top bar, like the web header on a phone: the NEXUS lockup at the start, then the bell
 * (with the unread count), language, theme and the account menu.
 */
@Composable
fun HomeTopBar(app: AppController) {
    val shell = LocalShell.current
    BarFrame {
        // The box takes the free room; the lockup (always left-to-right inside) sits at its reading start.
        Box(Modifier.padding(horizontal = NexusSpace.sm).weight(1f), contentAlignment = Alignment.CenterStart) {
            Wordmark(Modifier.refreshAction(app), compact = true)
        }
        NxIconButton(Lucide.Bell, stringResource(Res.string.module_notifications), onClick = { app.navigate(Screen.Module(Destination.NOTIFICATIONS)) }, badge = shell.unread)
        NxIconButton(Lucide.Languages, stringResource(Res.string.shell_switch_language), onClick = {
            app.chooseLanguage(if (app.effectiveLanguage == "he") LanguageChoice.English else LanguageChoice.Hebrew)
        })
        val (themeIcon, themeLabel, next) = when (app.themeChoice) {
            ThemeChoice.System -> Triple(Lucide.Monitor, Res.string.shell_theme_system, ThemeChoice.Light)
            ThemeChoice.Light -> Triple(Lucide.Sun, Res.string.shell_theme_light, ThemeChoice.Dark)
            ThemeChoice.Dark -> Triple(Lucide.Moon, Res.string.shell_theme_dark, ThemeChoice.System)
        }
        NxIconButton(themeIcon, stringResource(themeLabel), onClick = { app.chooseTheme(next) })
        AccountMenu(app)
    }
}

/** The account icon opens the same short menu as on the web: account, shared, settings. */
@Composable
private fun AccountMenu(app: AppController) {
    var open by remember { mutableStateOf(false) }
    Box {
        NxIconButton(Lucide.UserRound, stringResource(Res.string.shell_account_menu), onClick = { open = true })
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            @Composable
            fun item(icon: ImageVector, label: String, go: () -> Unit) = DropdownMenuItem(
                text = { Text(label) },
                leadingIcon = { Icon(icon, null, tint = nexusPalette().muted, modifier = Modifier.size(18.dp)) },
                onClick = { open = false; go() },
            )
            item(Lucide.UserRound, stringResource(Res.string.module_account)) { app.navigate(Screen.Module(Destination.ACCOUNT)) }
            item(Lucide.Share2, stringResource(Res.string.module_shared)) { app.navigate(Screen.Module(Destination.SHARED)) }
            item(Lucide.Settings, stringResource(Res.string.settings_title)) { app.navigate(Screen.Settings) }
        }
    }
}

/**
 * A page's top bar: back (an arrow that points the reading way back), the title in the page-title
 * face, then the page's own actions as icon buttons.
 */
@Composable
fun PageTopBar(title: String, onBack: (() -> Unit)?, titleModifier: Modifier = Modifier, actions: @Composable RowScope.() -> Unit = {}) {
    BarFrame {
        if (onBack != null) NxIconButton(Lucide.ArrowLeft, stringResource(Res.string.back), onClick = onBack, mirrorInRtl = true)
        else Box(Modifier.width(NexusSpace.sm))
        Text(
            title,
            style = NexusType.pageTitle(title).copy(fontSize = 20.sp, lineHeight = 26.sp),
            color = nexusPalette().text,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f).padding(horizontal = NexusSpace.xs).then(titleModifier),
        )
        actions()
    }
}
