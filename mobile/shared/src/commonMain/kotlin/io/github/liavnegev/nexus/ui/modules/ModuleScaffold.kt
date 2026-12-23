@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.refresh
import io.github.liavnegev.nexus.resources.refreshing
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.PageLoaderMark
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.LocalServerActionsBlocked
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import org.jetbrains.compose.resources.stringResource
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.ui.OfflineBanner

/**
 * What every module screen gets: the controller (repository, navigation, display prefs) and,
 * for an item shared with the user, the instance to pass as `?instance=` on every call.
 */
class ModuleContext(val app: AppController, val instanceId: String?) {
    val repo get() = app.repository
}

/**
 * The common frame of a module page: the page bar (back arrow, title, action icons, refresh),
 * optional actions and floating button, offline banner, snackbar. Module screens put their
 * content in [content].
 *
 * [onRefresh] reloads the page's data without clearing it; it runs on every app-wide refresh
 * (every 5 minutes, on return after a few minutes away, when the server answers again, and from
 * the refresh button, which also covers the page with the page loader until the data is in).
 * While the server cannot be reached, buttons that need it are disabled and the floating button
 * is hidden, unless the page [worksOffline] (shopping queues its edits).
 */
@Composable
fun ModuleScaffold(
    ctx: ModuleContext,
    title: String,
    offlineSinceMs: Long? = null,
    snackbar: SnackbarHostState = remember { SnackbarHostState() },
    actions: @Composable RowScope.() -> Unit = {},
    floatingActionButton: @Composable () -> Unit = {},
    onRefresh: (() -> Unit)? = null,
    worksOffline: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    val app = ctx.app
    val repo = app.repository
    val offline = repo?.offline == true
    val blocked = offline && !worksOffline
    // A refresh that happened before this page opened is not this page's to repeat.
    val tick = app.refreshTick
    val openedAt = remember { tick }
    val refresh by rememberUpdatedState(onRefresh)
    LaunchedEffect(tick) { if (tick != openedAt) refresh?.invoke() }
    Scaffold(
        topBar = {
            io.github.liavnegev.nexus.ui.PageTopBar(title, onBack = if (showBack(ctx)) ({ ctx.app.back() }) else null) {
                actions()
                NxIconButton(Lucide.RefreshCw, stringResource(Res.string.refresh), onClick = { app.refreshAll(manual = true) }, enabled = !app.refreshing, needsServer = false)
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
        floatingActionButton = { if (!blocked) floatingActionButton() },
    ) { pad ->
        Box(Modifier.padding(pad).fillMaxSize()) {
            Column(Modifier.fillMaxSize()) {
                OfflineBanner(offlineSinceMs ?: if (offline) repo.lastOnlineMs else null)
                CompositionLocalProvider(LocalServerActionsBlocked provides blocked) { content() }
            }
            if (app.refreshing) RefreshCover()
        }
    }
}

/** A manual refresh: the page loader over the page (still visible behind) until the new data is in. */
@Composable
internal fun RefreshCover() {
    val label = stringResource(Res.string.refreshing)
    Box(
        Modifier.fillMaxSize().background(nexusPalette().bg.copy(alpha = 0.7f)).semantics { contentDescription = label },
        contentAlignment = Alignment.TopCenter,
    ) { PageLoaderMark(modifier = Modifier.padding(top = 120.dp)) }
}

/**
 * A page reached from the tab bar is a top-level page, so it has no back arrow (system back
 * still returns to Home). Pages opened from somewhere else (the bell, the account menu, a link
 * inside another page) keep the arrow.
 */
private fun showBack(ctx: ModuleContext): Boolean {
    val stack = ctx.app.backStack
    if (stack.size <= 1) return false
    val top = stack.last() as? io.github.liavnegev.nexus.Screen.Module ?: return true
    val isTab = top.destination.moduleId != null || top.destination == Destination.ADMIN
    return !(isTab && stack.size == 2)
}
