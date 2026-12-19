@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.api.models.BriefTile
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

// ------------------------------------------------------------------ home

private fun moduleLabel(id: String): StringResource? = when (id) {
    "server" -> Res.string.module_server
    "apps" -> Res.string.module_apps
    "admin" -> Res.string.module_admin
    "shopping" -> Res.string.module_shopping
    "calendar" -> Res.string.module_calendar
    "tasks" -> Res.string.module_tasks
    "finance" -> Res.string.module_finance
    "nutrition" -> Res.string.module_nutrition
    "smartHome" -> Res.string.module_smartHome
    "printer" -> Res.string.module_printer
    else -> null
}

@Composable
fun moduleName(id: String): String = moduleLabel(id)?.let { stringResource(it) } ?: id

@Composable
fun HomeScreen(app: AppController) {
    val repo = app.repository ?: return
    val scope = rememberCoroutineScope()
    val me = remember(repo) { RemoteState(scope) { repo.me() } }
    val tiles = remember(repo) { RemoteState(scope) { repo.briefTiles() } }
    val all = listOf<RemoteState<*>>(me, tiles)
    // Pull-to-refresh also restarts every card's own timer, so each one asks again at once.
    var refreshTick by remember { mutableStateOf(0) }
    fun refreshAll() { all.forEach { it.refresh() }; refreshTick++ }
    LaunchedEffect(repo) { all.forEach { it.refresh() } }
    LaunchedEffect(me.data) { me.data?.let { app.applyMe(it) } }

    val offline = all.mapNotNull { it.offlineSinceMs }.minOrNull()
    val loading = all.any { it.loading }
    val nothingYet = all.all { it.data == null }

    val modules = remember(repo) { RemoteState(scope) { repo.modules() } }
    LaunchedEffect(repo) { modules.refresh() }
    val activeModules = modules.data?.modules?.filter { it.status == io.github.liavnegev.nexus.api.models.Module.Status.ACTIVE }?.map { it.id }?.toSet()
    val drawer = androidx.compose.material3.rememberDrawerState(androidx.compose.material3.DrawerValue.Closed)
    androidx.compose.material3.ModalNavigationDrawer(
        drawerState = drawer,
        drawerContent = { AppDrawerContent(app, activeModules) { scope.launch { drawer.close() } } },
    ) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(Res.string.home_title)) },
                navigationIcon = { TextButton(onClick = { scope.launch { drawer.open() } }) { Text(stringResource(Res.string.menu)) } },
                actions = { TextButton(onClick = { app.navigate(Screen.Settings) }) { Text(stringResource(Res.string.settings_title)) } },
            )
        },
    ) { pad ->
        Column(Modifier.padding(pad)) {
            OfflineBanner(offline)
            PullToRefreshBox(isRefreshing = loading, onRefresh = ::refreshAll, modifier = Modifier.fillMaxSize()) {
                if (nothingYet && !loading && all.any { it.failed }) {
                    ErrorState(onRetry = ::refreshAll)
                } else {
                    LazyColumn(
                        contentPadding = PaddingValues(NexusSpace.lg),
                        verticalArrangement = Arrangement.spacedBy(NexusSpace.sm),
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        // The module briefs first (ADR-020), as on the web home page.
                        item { SectionTitle(stringResource(Res.string.home_at_a_glance)) }
                        val tileList: List<BriefTile> = tiles.data?.briefs.orEmpty()
                        if (tiles.data == null && tiles.failed) item { Muted(stringResource(Res.string.brief_load_failed)) }
                        items(tileList, key = { "${it.module}.${it.instanceId ?: "own"}" }) { t -> BriefTileCard(app, repo, t, refreshTick) }
                    }
                }
            }
        }
    }}
}

@Composable
private fun SectionTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = NexusSpace.md))
}

@Composable
private fun Muted(text: String) = Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun ErrorState(onRetry: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(NexusSpace.xl), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(stringResource(Res.string.offline_no_cache), textAlign = TextAlign.Center)
        Button(onClick = onRetry, modifier = Modifier.padding(top = NexusSpace.lg)) { Text(stringResource(Res.string.retry)) }
    }
}
