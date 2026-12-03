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
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.SetupError
import io.github.liavnegev.nexus.SignInError
import io.github.liavnegev.nexus.api.models.Instance
import io.github.liavnegev.nexus.api.models.LayoutBlock
import io.github.liavnegev.nexus.api.models.Module
import io.github.liavnegev.nexus.api.models.SpaceSummary
import io.github.liavnegev.nexus.data.LanguageChoice
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.ThemeChoice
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
private fun moduleName(id: String): String = moduleLabel(id)?.let { stringResource(it) } ?: id

@Composable
fun HomeScreen(app: AppController) {
    val repo = app.repository ?: return
    val scope = rememberCoroutineScope()
    val me = remember(repo) { RemoteState(scope) { repo.me() } }
    val spaces = remember(repo) { RemoteState(scope) { repo.spaces() } }
    val instances = remember(repo) { RemoteState(scope) { repo.instances() } }
    val modules = remember(repo) { RemoteState(scope) { repo.modules() } }
    val all = listOf<RemoteState<*>>(me, spaces, instances, modules)
    fun refreshAll() = all.forEach { it.refresh() }
    LaunchedEffect(repo) { refreshAll() }
    LaunchedEffect(me.data) { me.data?.let { app.updateServerLocale(it.user.locale?.value) } }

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
                        item { SectionTitle(stringResource(Res.string.home_my_spaces)) }
                        val spaceList: List<SpaceSummary> = spaces.data?.spaces.orEmpty().sortedBy { it.sortOrder }
                        if (spaceList.isEmpty() && spaces.data != null) item { Muted(stringResource(Res.string.home_no_spaces)) }
                        items(spaceList, key = { it.id }) { s ->
                            NexusCard(Modifier.clickable { app.navigate(Screen.SpaceDetail(s.id, s.name)) }) {
                                Text(listOfNotNull(s.icon, s.name).joinToString(" "), style = MaterialTheme.typography.titleMedium)
                            }
                        }
                        item { SectionTitle(stringResource(Res.string.home_shared)) }
                        val shared: List<Instance> = instances.data?.shared.orEmpty()
                        if (shared.isEmpty() && instances.data != null) item { Muted(stringResource(Res.string.home_no_shared)) }
                        items(shared, key = { it.id }) { i -> SharedInstanceCard(i) }
                        item { SectionTitle(stringResource(Res.string.home_modules)) }
                        items(modules.data?.modules.orEmpty(), key = { it.id }) { m -> ModuleRow(m) }
                    }
                }
            }
        }
    }
}

@Composable
private fun SharedInstanceCard(i: Instance) {
    NexusCard {
        Text(i.name ?: moduleName(i.module.value), style = MaterialTheme.typography.titleMedium)
        Text(stringResource(Res.string.home_owner_by, i.owner.name), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            stringResource(if (i.permission == Instance.Permission.EDIT) Res.string.permission_edit else Res.string.permission_view),
            style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ModuleRow(m: Module) {
    Row(Modifier.fillMaxWidth().padding(vertical = NexusSpace.xs), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(moduleName(m.id))
        Text(
            stringResource(
                when (m.status) {
                    Module.Status.ACTIVE -> Res.string.status_active
                    Module.Status.BUILDING -> Res.string.status_building
                    Module.Status.PLANNED -> Res.string.status_planned
                },
            ),
            color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall,
        )
    }
    HorizontalDivider()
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

// ------------------------------------------------------------------ settings

@Composable
fun SettingsScreen(app: AppController, versionName: String) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(Res.string.settings_title)) },
                navigationIcon = { TextButton(onClick = { app.back() }) { Text(stringResource(Res.string.back)) } },
            )
        },
    ) { pad ->
        Column(Modifier.padding(pad).verticalScroll(rememberScrollState()).padding(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.lg)) {
            NexusCard(title = stringResource(Res.string.settings_server)) {
                Text(app.serverUrl.orEmpty())
                app.userName?.let { Text(stringResource(Res.string.settings_signed_in_as, it), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                OutlinedButton(onClick = { app.changeServer() }) { Text(stringResource(Res.string.settings_change_server)) }
            }
            NexusCard(title = stringResource(Res.string.settings_language)) {
                Column(Modifier.selectableGroup()) {
                    ChoiceRow(app.language == LanguageChoice.System, stringResource(Res.string.lang_system)) { app.chooseLanguage(LanguageChoice.System) }
                    ChoiceRow(app.language == LanguageChoice.Hebrew, stringResource(Res.string.lang_he)) { app.chooseLanguage(LanguageChoice.Hebrew) }
                    ChoiceRow(app.language == LanguageChoice.English, stringResource(Res.string.lang_en)) { app.chooseLanguage(LanguageChoice.English) }
                }
            }
            NexusCard(title = stringResource(Res.string.settings_theme)) {
                Column(Modifier.selectableGroup()) {
                    ChoiceRow(app.themeChoice == ThemeChoice.System, stringResource(Res.string.theme_system)) { app.chooseTheme(ThemeChoice.System) }
                    ChoiceRow(app.themeChoice == ThemeChoice.Light, stringResource(Res.string.theme_light)) { app.chooseTheme(ThemeChoice.Light) }
                    ChoiceRow(app.themeChoice == ThemeChoice.Dark, stringResource(Res.string.theme_dark)) { app.chooseTheme(ThemeChoice.Dark) }
                }
            }
            // Not the orange main-action style: signing out is not what this screen is for.
            OutlinedButton(onClick = { app.signOut() }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(Res.string.settings_sign_out)) }
            Text(stringResource(Res.string.settings_version, versionName), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun ChoiceRow(selected: Boolean, label: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().selectable(selected = selected, onClick = onClick, role = Role.RadioButton).padding(vertical = NexusSpace.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(selected = selected, onClick = null)
        Text(label, modifier = Modifier.padding(start = NexusSpace.md))
    }
}
