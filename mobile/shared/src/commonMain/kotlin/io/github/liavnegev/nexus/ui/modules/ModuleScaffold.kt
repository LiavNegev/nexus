@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules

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
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import io.github.liavnegev.nexus.ui.kit.LocalServerActionsBlocked
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.ui.OfflineBanner
import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.ui.PullRefresh
import io.github.liavnegev.nexus.ui.refreshAction

/**
 * What every module screen gets: the controller (repository, navigation, display prefs) and,
 * for an item shared with the user, the instance to pass as `?instance=` on every call.
 */
class ModuleContext(val app: AppController, val instanceId: String?) {
    val repo get() = app.repository
}

/**
 * The common frame of a module page: the page bar (back arrow, title, action icons),
 * optional actions and floating button, offline banner, snackbar. Module screens put their
 * content in [content].
 *
 * [onRefresh] reloads the page's data without clearing it; it runs on every app-wide refresh
 * (every 5 minutes, on return after a few minutes away, when the server answers again, and on
 * pull-to-refresh, which every page gets from [PullRefresh] and which also shows the page loader
 * until the data is in). [onPull] replaces it for a pull, for a page that then does more than read
 * (the calendar syncs with Google). Inner tabs with data of their own use [OnAppRefresh].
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
    onPull: (() -> Unit)? = null,
    worksOffline: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    val app = ctx.app
    val repo = app.repository
    val offline = repo?.offline == true
    val blocked = offline && !worksOffline
    Scaffold(
        topBar = {
            io.github.liavnegev.nexus.ui.PageTopBar(title, onBack = if (showBack(ctx)) ({ ctx.app.back() }) else null, titleModifier = Modifier.refreshAction(app), actions = actions)
        },
        snackbarHost = { SnackbarHost(snackbar) },
        floatingActionButton = { if (!blocked) floatingActionButton() },
    ) { pad ->
        PullRefresh(app, Modifier.padding(pad).fillMaxSize()) {
            OnAppRefresh { if (app.refreshing && onPull != null) onPull() else onRefresh?.invoke() }
            Column(Modifier.fillMaxSize()) {
                OfflineBanner(offlineSinceMs ?: if (offline) repo.lastOnlineMs else null)
                CompositionLocalProvider(LocalServerActionsBlocked provides blocked) { content() }
            }
        }
    }
}

/**
 * A page reached from the tab bar is a top-level page, so it has no back arrow (system back
 * still returns to Home). A page the user hid from the bar and pages opened from somewhere else (the bell, the account menu, a link
 * inside another page) keep the arrow.
 */
private fun showBack(ctx: ModuleContext): Boolean {
    val stack = ctx.app.backStack
    if (stack.size <= 1) return false
    val top = stack.last() as? io.github.liavnegev.nexus.Screen.Module ?: return true
    return stack.size > 2 || ctx.app.tabs.none { it is io.github.liavnegev.nexus.Screen.Module && it.destination == top.destination }
}
