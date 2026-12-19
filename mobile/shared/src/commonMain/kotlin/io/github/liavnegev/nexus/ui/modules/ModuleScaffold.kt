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
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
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
 * The common frame of a module page: the page bar (back arrow, title, action icons), optional actions and
 * floating button, offline banner, snackbar. Module screens put their content in [content].
 */
@Composable
fun ModuleScaffold(
    ctx: ModuleContext,
    title: String,
    offlineSinceMs: Long? = null,
    snackbar: SnackbarHostState = remember { SnackbarHostState() },
    actions: @Composable RowScope.() -> Unit = {},
    floatingActionButton: @Composable () -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    Scaffold(
        topBar = { io.github.liavnegev.nexus.ui.PageTopBar(title, onBack = if (ctx.app.backStack.size > 1) ({ ctx.app.back() }) else null, actions = actions) },
        snackbarHost = { SnackbarHost(snackbar) },
        floatingActionButton = floatingActionButton,
    ) { pad ->
        Column(Modifier.padding(pad).fillMaxSize()) {
            OfflineBanner(offlineSinceMs)
            content()
        }
    }
}
