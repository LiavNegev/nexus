package io.github.liavnegev.nexus.ui.modules.server

import io.github.liavnegev.nexus.ui.ContainerLogo
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.runtime.CompositionLocalProvider
import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.api.models.UpdateStatus
import io.github.liavnegev.nexus.data.repo.ContainerAction
import io.github.liavnegev.nexus.data.repo.ContainerView
import io.github.liavnegev.nexus.data.repo.LogLine
import io.github.liavnegev.nexus.data.repo.ServerRepository
import io.github.liavnegev.nexus.data.repo.filterLogLines
import io.github.liavnegev.nexus.data.repo.formatBytes
import io.github.liavnegev.nexus.data.repo.formatPercent
import io.github.liavnegev.nexus.data.repo.parseLogLines
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LabelValueRow
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxTextField
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.formatInstant
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Instant

/** The web's /server/[name]: status, actions, update hint, facts, charts and logs of one container. */
@Composable
fun ContainerDetail(
    server: ServerRepository,
    control: ServerControl,
    name: String,
    container: ContainerView?,
    dockerOk: Boolean,
    busy: Boolean,
    failed: Boolean,
    onAction: (ContainerView, ContainerAction) -> Unit,
    onOpenStore: () -> Unit,
) {
    val palette = nexusPalette()
    ControlPage(control) {
        JobCard(control.tracker)
        Text(name, style = io.github.liavnegev.nexus.theme.NexusType.pageTitle(name), maxLines = 2)
        if (container == null) {
            NxCard { MutedText(stringResource(if (dockerOk) Res.string.server_logs_empty else Res.string.server_docker_down)) }
            return@ControlPage
        }
        val since = if (container.state == "running" && container.startedAt != null)
            parse(container.startedAt)?.let { stringResource(Res.string.server_started, formatInstant(it)) }
        else container.finishedAt?.let { parse(it) }?.let { stringResource(Res.string.server_stopped, formatInstant(it)) }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.CenterVertically) {
            ContainerLogo(container.icon, container.name, 44.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                ContainerStatus(container)
                if (since != null) MutedText(since)
            }
            ContainerButtons(container, busy, onAction)
        }
        if (failed) Text(stringResource(Res.string.server_action_failed), color = palette.danger, style = MaterialTheme.typography.bodyMedium)

        val update = control.data?.containers?.firstOrNull { it.name == container.name }?.takeIf { it.status == UpdateStatus.AVAILABLE }
        if (update != null) {
            var asking by remember { mutableStateOf(false) }
            NxCard {
                ServerCardTitle(stringResource(Res.string.server_update_title))
                ContainerUpdateRow(update, control.canStart, showName = false, { control.clearError(); asking = true }, onOpenStore)
                if (!asking) control.error?.let { Notice(stringResource(it)) }
            }
            if (asking) ControlDialogs(control, ControlDialog.Container(update.name)) { asking = false; control.clearError() }
        } else if (container.updateAvailable && control.data?.host?.available != true) {
            // Without the host service the worker's own check still knows about a newer image.
            NxCard {
                ServerCardTitle(stringResource(Res.string.server_update_title))
                MutedText(stringResource(if (container.storeApp != null) Res.string.server_update_in_store else Res.string.server_update_by_hand))
                if (container.storeApp != null) NxButton(stringResource(Res.string.server_open_store), onOpenStore, variant = NxButtonVariant.Outline, icon = Lucide.ExternalLink)
            }
        }

        NxCard {
            LabelValueRow(stringResource(Res.string.server_cpu), formatPercent(container.cpuPct, 1))
            LabelValueRow(stringResource(Res.string.server_memory), ltrBytes(container.memUsed))
            LabelValueRow(stringResource(Res.string.server_restarts), container.restartCount.toString())
            LabelValueRow(stringResource(Res.string.server_restart_policy), container.restartPolicy)
        }
        NxCard {
            Fact(stringResource(Res.string.server_image), container.image)
            Fact(stringResource(Res.string.server_stack), container.project ?: "–")
            Fact(stringResource(Res.string.server_ports), if (container.ports.isEmpty()) "–" else container.ports.joinToString(", "))
        }

        HistoryCharts(server, container = container.name, paused = { control.serverAway })
        LogViewer(server, container.name)
    }
}

private fun parse(s: String): Instant? = runCatching { Instant.parse(s) }.getOrNull()

@Composable
private fun Fact(label: String, value: String) {
    Column {
        MutedText(label)
        // Image names, stacks and ports are code-like text: always left to right.
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Text(value, style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers), modifier = Modifier.fillMaxWidth())
        }
    }
}

/** Recent log lines with live follow (polled every 3 s) and a text filter. */
@Composable
private fun LogViewer(server: ServerRepository, name: String) {
    val palette = nexusPalette()
    var lines by remember(name) { mutableStateOf<List<LogLine>>(emptyList()) }
    var follow by remember(name) { mutableStateOf(true) }
    var filter by remember(name) { mutableStateOf("") }
    var failed by remember(name) { mutableStateOf(false) }
    var reload by remember(name) { mutableStateOf(0) }

    // Not following: a pull reads the log again.
    OnAppRefresh { reload++ }
    LaunchedEffect(name, follow, reload) {
        do {
            try { lines = parseLogLines(server.logs(name)); failed = false }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { failed = true }
            if (follow) delay(3_000)
        } while (follow)
    }
    val visible = filterLogLines(lines, filter)
    val state = rememberLazyListState()
    var pinned by remember { mutableStateOf(true) }
    LaunchedEffect(state) { snapshotFlow { state.isScrollInProgress }.collect { if (!it) pinned = !state.canScrollForward } }
    LaunchedEffect(visible.size, visible.lastOrNull()?.text) { if (pinned && visible.isNotEmpty()) state.scrollToItem(visible.lastIndex) }

    SectionHeader(stringResource(Res.string.server_logs))
    Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked = follow, onCheckedChange = { follow = it })
        Text(stringResource(Res.string.server_logs_follow), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
    }
    NxTextField(
        value = filter, onValueChange = { filter = it }, singleLine = true,
        placeholder = stringResource(Res.string.server_logs_filter), modifier = Modifier.fillMaxWidth(),
    )
    NxCard {
        // Log text is code: left to right in every language.
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            if (failed) Text(stringResource(Res.string.server_logs_error), color = palette.danger)
            else if (visible.isEmpty()) MutedText(stringResource(Res.string.server_logs_empty))
            else LazyColumn(Modifier.fillMaxWidth().height(320.dp), state = state) {
                items(visible, key = { it.id }) { l ->
                    Text(
                        (if (l.time != null) l.time + " " else "") + l.text,
                        fontFamily = FontFamily.Monospace, fontSize = 11.sp, lineHeight = 15.sp, color = palette.text,
                    )
                }
            }
        }
        MutedText(stringResource(Res.string.server_logs_count, visible.size, lines.size))
    }
}
