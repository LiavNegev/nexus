@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)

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
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import io.github.liavnegev.nexus.resources.shell_greeting
import io.github.liavnegev.nexus.resources.shell_greeting_anon
import io.github.liavnegev.nexus.resources.shell_tagline
import io.github.liavnegev.nexus.ui.kit.PageTitle
import io.github.liavnegev.nexus.ui.kit.ShortcutChip
import io.github.liavnegev.nexus.ui.kit.moduleIcon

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
    // The app-wide refresh (5 minutes, back from away, server back, refresh button): silent.
    val appTick = app.refreshTick
    val openedAt = remember { appTick }
    LaunchedEffect(appTick) { if (appTick != openedAt) refreshAll() }
    // The pull spinner shows only for a pull, not for the silent refreshes.
    var pulled by remember { mutableStateOf(false) }
    LaunchedEffect(me.data) { me.data?.let { app.applyMe(it) } }

    val offline = all.mapNotNull { it.offlineSinceMs }.minOrNull() ?: if (repo.offline) repo.lastOnlineMs else null
    val loading = all.any { it.loading }
    LaunchedEffect(loading) { if (!loading) pulled = false }
    val nothingYet = all.all { it.data == null }

    Box(Modifier.fillMaxSize()) {
    Column(Modifier.fillMaxSize()) {
        HomeTopBar(app)
        OfflineBanner(offline)
        PullToRefreshBox(isRefreshing = pulled && loading, onRefresh = { pulled = true; refreshAll() }, modifier = Modifier.fillMaxSize()) {
            if (nothingYet && !loading && all.any { it.failed }) {
                ErrorState(onRetry = ::refreshAll)
            } else {
                // The web home page (brief-tiles.tsx): greeting, the main cards full width, the
                // compact KPI cards two per row, then the shortcut chips.
                val tileList: List<BriefTile> = tiles.data?.briefs.orEmpty()
                val briefs = tileList.filter { it.kind != BriefTile.Kind.LINK }
                val main = briefs.filter { it.module in MAIN_BRIEF_MODULES }
                val kpis = briefs.filter { it.module !in MAIN_BRIEF_MODULES }
                val links = tileList.filter { it.kind == BriefTile.Kind.LINK }
                fun key(t: BriefTile) = "${t.module}.${t.instanceId ?: "own"}"
                LazyColumn(
                    contentPadding = PaddingValues(NexusSpace.lg),
                    verticalArrangement = Arrangement.spacedBy(NexusSpace.md),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    item {
                        val name = app.userName
                        PageTitle(
                            if (name.isNullOrBlank()) stringResource(Res.string.shell_greeting_anon) else stringResource(Res.string.shell_greeting, name),
                            subtitle = stringResource(Res.string.shell_tagline),
                            modifier = Modifier.padding(top = NexusSpace.sm, bottom = NexusSpace.sm),
                        )
                    }
                    if (tiles.data == null && tiles.failed) item { Muted(stringResource(Res.string.brief_load_failed)) }
                    // Until the tile list arrives: the shape of the home page, not an empty screen.
                    if (tiles.data == null && !tiles.failed) item { LoadingSkeleton(SkeletonKind.Home) }
                    items(main, key = ::key) { t -> BriefTileCard(app, repo, t, refreshTick, Modifier.fillMaxWidth()) }
                    items(kpis.chunked(2), key = { row -> row.joinToString("|", transform = ::key) }) { row ->
                        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                            row.forEach { t -> BriefTileCard(app, repo, t, refreshTick, Modifier.weight(1f).fillMaxHeight()) }
                            if (row.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                    if (links.isNotEmpty()) item {
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                            links.forEach { t ->
                                ShortcutChip(
                                    moduleIcon(t.module), t.title ?: moduleName(t.module), onClick = { app.openPage(t.href) },
                                    hint = t.sharedBy?.name?.let { stringResource(Res.string.brief_shared_by, it) },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
    if (app.refreshing) io.github.liavnegev.nexus.ui.modules.RefreshCover()
    }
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
