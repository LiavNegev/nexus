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
import io.github.liavnegev.nexus.SetupError
import io.github.liavnegev.nexus.SignInError
import io.github.liavnegev.nexus.api.models.LayoutBlock
import io.github.liavnegev.nexus.api.models.BriefTile
import io.github.liavnegev.nexus.api.models.SpaceSummary
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.layout.BlockKind
import io.github.liavnegev.nexus.layout.Layouts
import io.github.liavnegev.nexus.layout.WidgetContent
import io.github.liavnegev.nexus.layout.Widgets
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

// ------------------------------------------------------------------ setup

@Composable
fun SetupScreen(app: AppController) {
    var text by remember { mutableStateOf(app.serverUrl.orEmpty()) }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(NexusSpace.xl),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.lg, Alignment.CenterVertically),
    ) {
        Wordmark()
        Text(stringResource(Res.string.setup_title), style = MaterialTheme.typography.headlineMedium)
        Text(stringResource(Res.string.setup_hint), color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(
            value = text, onValueChange = { text = it },
            label = { Text(stringResource(Res.string.setup_address)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            isError = app.setupError != null,
            modifier = Modifier.fillMaxWidth(),
        )
        app.setupError?.let {
            Text(
                stringResource(
                    when (it) {
                        SetupError.Invalid -> Res.string.setup_error_invalid
                        SetupError.Cleartext -> Res.string.setup_error_http
                        SetupError.Unreachable -> Res.string.setup_error_unreachable
                        SetupError.NotNexus -> Res.string.setup_error_not_nexus
                    },
                ),
                color = MaterialTheme.colorScheme.error,
            )
        }
        Button(onClick = { app.connect(text) }, enabled = !app.setupBusy && text.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
            if (app.setupBusy) CircularProgressIndicator(Modifier.padding(end = NexusSpace.sm).then(Modifier), strokeWidth = 2.dp)
            Text(stringResource(if (app.setupBusy) Res.string.setup_checking else Res.string.setup_connect))
        }
    }
}

// ------------------------------------------------------------------ sign in

@Composable
fun SignInScreen(app: AppController) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(NexusSpace.xl),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.lg, Alignment.CenterVertically),
    ) {
        Text(stringResource(Res.string.signin_title), style = MaterialTheme.typography.headlineMedium)
        Text(app.serverUrl.orEmpty(), color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(stringResource(Res.string.signin_hint))
        app.signInError?.let {
            Text(
                stringResource(if (it == SignInError.State) Res.string.signin_error_state else Res.string.signin_error_generic),
                color = MaterialTheme.colorScheme.error,
            )
        }
        Button(onClick = { app.startSignIn() }, enabled = !app.signInBusy, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(if (app.signInBusy) Res.string.signin_waiting else Res.string.signin_button))
        }
        if (app.signInBusy) TextButton(onClick = { app.cancelSignInWait() }) { Text(stringResource(Res.string.retry)) }
        OutlinedButton(onClick = { app.changeServer() }, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(Res.string.signin_change_server))
        }
    }
}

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
    val spaces = remember(repo) { RemoteState(scope) { repo.spaces() } }
    val tiles = remember(repo) { RemoteState(scope) { repo.briefTiles() } }
    val all = listOf<RemoteState<*>>(me, spaces, tiles)
    // Pull-to-refresh also restarts every card's own timer, so each one asks again at once.
    var refreshTick by remember { mutableStateOf(0) }
    fun refreshAll() { all.forEach { it.refresh() }; refreshTick++ }
    LaunchedEffect(repo) { all.forEach { it.refresh() } }
    LaunchedEffect(me.data) { me.data?.let { app.applyMe(it) } }

    val offline = all.mapNotNull { it.offlineSinceMs }.minOrNull()
    val loading = all.any { it.loading }
    val nothingYet = all.all { it.data == null }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(Res.string.home_title)) },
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
                        // The module briefs first (ADR-020), as on the web home page; then the person's spaces.
                        item { SectionTitle(stringResource(Res.string.home_at_a_glance)) }
                        val tileList: List<BriefTile> = tiles.data?.briefs.orEmpty()
                        if (tiles.data == null && tiles.failed) item { Muted(stringResource(Res.string.brief_load_failed)) }
                        items(tileList, key = { "${it.module}.${it.instanceId ?: "own"}" }) { t -> BriefTileCard(app, repo, t, refreshTick) }
                        item { SectionTitle(stringResource(Res.string.home_my_spaces)) }
                        val spaceList: List<SpaceSummary> = spaces.data?.spaces.orEmpty().sortedBy { it.sortOrder }
                        if (spaceList.isEmpty() && spaces.data != null) item { Muted(stringResource(Res.string.home_no_spaces)) }
                        items(spaceList, key = { it.id }) { s ->
                            NexusCard(Modifier.clickable { app.navigate(Screen.SpaceDetail(s.id, s.name)) }) {
                                Text(listOfNotNull(s.icon, s.name).joinToString(" "), style = MaterialTheme.typography.titleMedium)
                            }
                        }
                    }
                }
            }
        }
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

// ------------------------------------------------------------------ space

@Composable
fun SpaceScreen(app: AppController, spaceId: String, name: String) {
    val repo = app.repository ?: return
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val actionFailed = stringResource(Res.string.action_failed)

    val space = remember(repo, spaceId) { RemoteState(scope) { repo.space(spaceId) } }
    val blocks: List<LayoutBlock> = remember(space.data) { space.data?.layout?.blocks?.let { Layouts.phoneOrder(it) }.orEmpty() }
    val widgets = remember(repo, spaceId) {
        RemoteState(scope) {
            val toFetch = space.data?.layout?.blocks.orEmpty().filter { BlockKind.of(it.type).let { k -> k != BlockKind.Heading && k != BlockKind.Unknown } }
            if (toFetch.isEmpty()) Loaded(emptyMap()) else repo.widgetData(spaceId, toFetch)
        }
    }
    fun refreshAll() {
        scope.launch {
            // Layout first (blocks decide which widget data to request), then all widget data in one call.
            space.refresh()
            while (space.loading) kotlinx.coroutines.delay(30)
            widgets.refresh()
        }
    }
    LaunchedEffect(repo, spaceId) { refreshAll() }

    fun act(block: suspend () -> Unit) {
        scope.launch {
            try { block(); widgets.refresh() }
            catch (e: CancellationException) { throw e }
            catch (e: io.github.liavnegev.nexus.data.UnauthorizedException) { }
            catch (e: Exception) { snackbar.showSnackbar(actionFailed) }
        }
    }

    val offline = listOfNotNull(space.offlineSinceMs, widgets.offlineSinceMs).minOrNull()
    val loading = space.loading || widgets.loading
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(space.data?.name ?: name) },
                navigationIcon = { TextButton(onClick = { app.back() }) { Text(stringResource(Res.string.back)) } },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { pad ->
        Column(Modifier.padding(pad)) {
            OfflineBanner(offline)
            PullToRefreshBox(isRefreshing = loading, onRefresh = ::refreshAll, modifier = Modifier.fillMaxSize()) {
                if (space.data == null) {
                    if (space.failed && !space.loading) ErrorState(onRetry = ::refreshAll) else Box(Modifier.fillMaxSize())
                } else {
                    LazyColumn(
                        contentPadding = PaddingValues(NexusSpace.lg),
                        verticalArrangement = Arrangement.spacedBy(NexusSpace.md),
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        if (blocks.isEmpty()) item { Muted(stringResource(Res.string.space_empty)) }
                        items(blocks, key = { it.id }) { block ->
                            val kind = BlockKind.of(block.type)
                            val content = Widgets.resolve(block, widgets.data?.get(block.id))
                            val instanceId = block.source?.instanceId
                            val actions = WidgetActions(
                                setShoppingState = { id, st -> act { repo.setShoppingState(instanceId, id, st) } },
                                setTaskCompleted = { t, done -> act { repo.setTaskCompleted(instanceId, t, done) } },
                                runEntityAction = { id, a -> act { repo.runEntityAction(instanceId, id, a) } },
                            )
                            WidgetView(kind, block.title, content, actions)
                        }
                    }
                }
            }
        }
    }
}
