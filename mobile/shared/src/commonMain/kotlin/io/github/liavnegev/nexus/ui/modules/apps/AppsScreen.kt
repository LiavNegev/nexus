package io.github.liavnegev.nexus.ui.modules.apps

import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.repo.APP_CATEGORIES
import io.github.liavnegev.nexus.data.repo.AppsRepository
import io.github.liavnegev.nexus.data.repo.StoreApp
import io.github.liavnegev.nexus.data.repo.anyJobActive
import io.github.liavnegev.nexus.data.repo.filterApps
import io.github.liavnegev.nexus.data.repo.isJobActive
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxSegmented
import io.github.liavnegev.nexus.ui.kit.NxTextField
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.RemoteState
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import io.github.liavnegev.nexus.ui.modules.shared.FailedBlock
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import kotlinx.coroutines.delay
import org.jetbrains.compose.resources.stringResource

private enum class StoreTab { Store, Installed }

/** Native app store (admin, ADR-025): catalog, detail, install, uninstall, actions with job progress. */
@Composable
fun AppsScreen(ctx: ModuleContext) {
    val repo = ctx.repo ?: return
    val apps = remember(repo) { AppsRepository(repo) }
    val scope = rememberCoroutineScope()
    val overview = remember(apps) { RemoteState(scope) { apps.overview() } }
    val busy = overview.data?.apps?.let { anyJobActive(it) } ?: false
    // Fast while a job runs, slow otherwise (same rhythm as the web page).
    LaunchedEffect(overview, busy) { while (true) { overview.refresh(); delay(if (busy) 3_000 else 30_000) } }
    // The open app lives in the navigation entry (instanceId "app:<id>"): Back returns to the catalog.
    val openId = ctx.instanceId?.takeIf { it.startsWith("app:") }?.removePrefix("app:")
    val open = overview.data?.apps?.firstOrNull { it.id == openId }

    ModuleScaffold(ctx, onRefresh = { overview.refresh() }, title = open?.name ?: stringResource(Res.string.module_apps), offlineSinceMs = overview.offlineSinceMs) {
        val data = overview.data
        when {
            data == null -> if (overview.failed) FailedBlock({ overview.refresh() }) else LoadingSkeleton(SkeletonKind.Cards, Modifier.padding(NexusSpace.lg))
            open != null -> AppDetail(apps, open, onChanged = { overview.refresh() })
            else -> Catalog(data.apps, data.dockerOk) { ctx.app.navigate(io.github.liavnegev.nexus.Screen.Module(io.github.liavnegev.nexus.ui.modules.Destination.APPS, "app:$it")) }
        }
    }
}

@Composable
private fun Catalog(all: List<StoreApp>, dockerOk: Boolean, onOpen: (String) -> Unit) {
    val lang = LocalUiLanguage.current
    var tab by rememberSaveable { mutableStateOf(StoreTab.Store) }
    var category by rememberSaveable { mutableStateOf<String?>(null) }
    var query by rememberSaveable { mutableStateOf("") }
    val installed = all.filter { it.install != null }
    val suggested = all.filter { it.suggestion != null }
    val needle = query.trim()
    val visible = filterApps(all, category, query, lang)

    PageColumn {
        MutedText(stringResource(Res.string.apps_subtitle))
        NxSegmented(StoreTab.entries.map { it to if (it == StoreTab.Store) stringResource(Res.string.apps_tab_store) else stringResource(Res.string.apps_tab_installed, installed.size) }, tab, onSelect = { tab = it })
        if (!dockerOk) MutedText(stringResource(Res.string.apps_docker_down))
        if (tab == StoreTab.Store) {
            if (suggested.isNotEmpty() && needle.isEmpty() && category == null) {
                SectionHeader(stringResource(Res.string.apps_suggested))
                suggested.forEach { a ->
                    NxCard(onClick = { onOpen(a.id) }) {
                        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.Top) {
                            AppAvatar(a)
                            Column(Modifier.weight(1f)) {
                                Text(a.name, style = NexusType.cardTitle(a.name))
                                MutedText(a.suggestion?.pick(lang).orEmpty())
                            }
                        }
                    }
                }
            }
            NxTextField(
                value = query, onValueChange = { query = it }, singleLine = true, placeholder = stringResource(Res.string.apps_search), modifier = Modifier.fillMaxWidth(),
                leadingIcon = { androidx.compose.material3.Icon(Lucide.Search, null, tint = nexusPalette().muted, modifier = Modifier.size(18.dp)) },
            )
            NxSegmented((listOf<String?>(null) + APP_CATEGORIES).map { it to categoryLabel(it) }, category, onSelect = { category = it })
            if (visible.isEmpty()) NxCard { MutedText(stringResource(Res.string.apps_no_matches)) }
            visible.forEach { a ->
                NxCard(onClick = { onOpen(a.id) }) {
                    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.CenterVertically) {
                        AppAvatar(a)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(a.name, style = NexusType.cardTitle(a.name), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            MutedText(a.tagline.pick(lang))
                            Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                                MutedText(categoryLabel(a.category))
                                StateBadge(a)
                                if (a.featured && a.state == "available") MutedText(stringResource(Res.string.apps_popular))
                            }
                        }
                    }
                }
            }
        } else {
            if (installed.isEmpty()) NxCard { MutedText(stringResource(Res.string.apps_none_installed)) }
            installed.forEach { a ->
                NxCard(onClick = { onOpen(a.id) }) {
                    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.CenterVertically) {
                        AppAvatar(a)
                        Column(Modifier.weight(1f)) {
                            Text(a.name, style = NexusType.cardTitle(a.name))
                            a.install?.ports?.get("web")?.let { Text(isolateLtr(":$it"), style = MaterialTheme.typography.bodySmall.merge(io.github.liavnegev.nexus.theme.NexusNumbers), color = nexusPalette().muted) }
                        }
                        StateBadge(a)
                    }
                }
            }
        }
    }
}

@Composable
internal fun categoryLabel(c: String?) = stringResource(
    when (c) {
        "media" -> Res.string.apps_cat_media
        "home" -> Res.string.apps_cat_home
        "files" -> Res.string.apps_cat_files
        "tools" -> Res.string.apps_cat_tools
        else -> Res.string.apps_cat_all
    },
)

/** The app's first letter on a round tile (no icon library; the web draws the real logo). */
@Composable
internal fun AppAvatar(a: StoreApp, size: Int = 40) {
    Box(Modifier.size(size.dp).background(nexusPalette().surface2, CircleShape), contentAlignment = Alignment.Center) {
        Text(a.name.take(1).uppercase(), style = MaterialTheme.typography.titleMedium, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold)
    }
}

/** Working / status / update / elsewhere / recommended (the web's StateBadge) as plain coloured text. */
@Composable
internal fun StateBadge(a: StoreApp) {
    val p = nexusPalette()
    val job = a.job?.takeIf { isJobActive(it) }
    val install = a.install
    val (text, color) = when {
        job != null -> workingLabel(job.action) to p.warning
        install != null -> {
            val base = when (install.status) { "running" -> Res.string.apps_status_running; "failed" -> Res.string.apps_status_failed; "installing" -> Res.string.apps_status_installing; else -> Res.string.apps_status_stopped }
            val c = when (install.status) { "running" -> p.success; "failed" -> p.danger; else -> p.muted }
            val label = stringResource(base) + if (a.updateAvailable) " · " + stringResource(Res.string.apps_update_available) else ""
            label to c
        }
        a.state == "running-elsewhere" -> stringResource(Res.string.apps_running_elsewhere) to p.muted
        a.suggestion != null -> stringResource(Res.string.apps_recommended) to p.text
        else -> return
    }
    Text(text, style = MaterialTheme.typography.labelMedium, color = color)
}

@Composable
internal fun workingLabel(action: String) = stringResource(
    when (action) {
        "install" -> Res.string.apps_working_install
        "start" -> Res.string.apps_working_start
        "stop" -> Res.string.apps_working_stop
        "restart" -> Res.string.apps_working_restart
        "update" -> Res.string.apps_working_update
        else -> Res.string.apps_working_uninstall
    },
)

@Composable
internal fun AppsCardTitle(text: String) = Text(text, style = NexusType.cardTitle(text))
