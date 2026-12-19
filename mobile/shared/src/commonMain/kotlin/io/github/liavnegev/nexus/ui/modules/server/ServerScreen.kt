package io.github.liavnegev.nexus.ui.modules.server

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.repo.ContainerAction
import io.github.liavnegev.nexus.data.repo.ContainerView
import io.github.liavnegev.nexus.data.repo.HostState
import io.github.liavnegev.nexus.data.repo.ServerRepository
import io.github.liavnegev.nexus.data.repo.SortMode
import io.github.liavnegev.nexus.data.repo.StatusTone
import io.github.liavnegev.nexus.data.repo.formatBytes
import io.github.liavnegev.nexus.data.repo.formatPercent
import io.github.liavnegev.nexus.data.repo.groupByProject
import io.github.liavnegev.nexus.data.repo.sortContainers
import io.github.liavnegev.nexus.data.repo.statusTone
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.Led
import io.github.liavnegev.nexus.ui.LedTone
import io.github.liavnegev.nexus.ui.NexusCard
import io.github.liavnegev.nexus.ui.RemoteState
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import io.github.liavnegev.nexus.ui.modules.shared.ChipChoice
import io.github.liavnegev.nexus.ui.modules.shared.ConfirmDialog
import io.github.liavnegev.nexus.ui.modules.shared.ErrorLine
import io.github.liavnegev.nexus.ui.modules.shared.FailedBlock
import io.github.liavnegev.nexus.ui.modules.shared.MutedText
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import io.github.liavnegev.nexus.ui.modules.shared.SectionTitle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Clock
import kotlin.time.Instant

// The worker samples every 30 seconds; after three misses the numbers are called stale.
private const val STALE_MS = 100_000L
private const val CONTAINER_PREFIX = "container:"

/** Native Server page (admin, ADR-025): host stats, history, containers, and a detail page per container. */
@Composable
fun ServerScreen(ctx: ModuleContext) {
    val repo = ctx.repo ?: return
    val server = remember(repo) { ServerRepository(repo) }
    val scope = rememberCoroutineScope()
    val overview = remember(server) { RemoteState(scope) { server.overview() } }
    LaunchedEffect(overview) { while (true) { overview.refresh(); delay(10_000) } }
    // The open container lives in the navigation entry (instanceId "container:<name>"), so the Back
    // button and the phone's back gesture both return to the list.
    val openName = ctx.instanceId?.takeIf { it.startsWith(CONTAINER_PREFIX) }?.removePrefix(CONTAINER_PREFIX)
    var pending by remember { mutableStateOf<Pair<ContainerView, ContainerAction>?>(null) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val title = openName ?: stringResource(Res.string.module_server)

    fun run(c: ContainerView, action: ContainerAction) {
        scope.launch {
            busy = true; failed = false
            try { server.act(c.name, action); overview.refresh() }
            catch (e: CancellationException) { throw e }
            catch (e: io.github.liavnegev.nexus.data.UnauthorizedException) { /* signed out by the controller */ }
            catch (e: Exception) { failed = true }
            finally { busy = false }
        }
    }
    // Start needs no confirmation; stop and restart do (as on the web).
    val request: (ContainerView, ContainerAction) -> Unit = { c, a -> if (a == ContainerAction.Start) run(c, a) else pending = c to a }

    ModuleScaffold(ctx, title = title, offlineSinceMs = overview.offlineSinceMs) {
        val data = overview.data
        if (data == null) {
            if (overview.failed) FailedBlock({ overview.refresh() }) else MutedText(stringResource(Res.string.loading), Modifier.padding(NexusSpace.lg))
        } else {
            val open = openName?.let { n -> data.containers.firstOrNull { it.name == n } }
            if (openName != null) {
                ContainerDetail(server, openName!!, open, data.dockerOk, busy, failed, request, onOpenStore = { ctx.app.navigate(io.github.liavnegev.nexus.Screen.Module(io.github.liavnegev.nexus.ui.modules.Destination.APPS)) })
            } else {
                Dashboard(server, data, busy, failed, request) { ctx.app.navigate(io.github.liavnegev.nexus.Screen.Module(io.github.liavnegev.nexus.ui.modules.Destination.SERVER, CONTAINER_PREFIX + it)) }
            }
        }
    }

    pending?.let { (c, a) ->
        ConfirmDialog(
            title = stringResource(if (a == ContainerAction.Stop) Res.string.server_confirm_stop else Res.string.server_confirm_restart, c.name),
            body = stringResource(if (a == ContainerAction.Stop) Res.string.server_confirm_stop_body else Res.string.server_confirm_restart_body),
            confirmLabel = stringResource(if (a == ContainerAction.Stop) Res.string.server_stop else Res.string.server_restart),
            danger = a == ContainerAction.Stop,
            onConfirm = { pending = null; run(c, a) },
            onDismiss = { pending = null },
        )
    }
}

@Composable
private fun Dashboard(
    server: ServerRepository,
    data: io.github.liavnegev.nexus.data.repo.ServerOverview,
    busy: Boolean,
    failed: Boolean,
    onAction: (ContainerView, ContainerAction) -> Unit,
    onOpen: (String) -> Unit,
) {
    val host = data.host
    val palette = nexusPalette()
    var sortOrdinal by rememberSaveable { mutableStateOf(0) }
    val sort = SortMode.entries[sortOrdinal]
    // A heaviest-first order that holds still between the 10-second refreshes.
    var names by remember { mutableStateOf<List<String>?>(null) }
    val latest by androidx.compose.runtime.rememberUpdatedState(data.containers)
    LaunchedEffect(sort) {
        if (sort == SortMode.Stack) { names = null; return@LaunchedEffect }
        while (true) { names = sortContainers(latest, sort).map { it.name }; delay(30_000) }
    }
    val ordered = if (sort == SortMode.Stack) data.containers else {
        val byName = data.containers.associateBy { it.name }
        val n = names
        if (n == null) sortContainers(data.containers, sort) else n.mapNotNull { byName[it] } + data.containers.filter { it.name !in n }
    }
    val groups = if (sort == SortMode.Stack) groupByProject(data.containers) else listOf(null to ordered)
    val running = data.containers.count { it.state == "running" }

    PageColumn {
        val sampled = host?.let { runCatching { Instant.parse(it.sampledAt) }.getOrNull() }
        Text(
            if (sampled != null) stringResource(Res.string.server_updated, formatInstant(sampled)) else stringResource(Res.string.server_waiting),
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (sampled != null && Clock.System.now().toEpochMilliseconds() - sampled.toEpochMilliseconds() > STALE_MS) {
            Banner(stringResource(Res.string.server_stale, formatInstant(sampled)))
        }
        if (!data.dockerOk) Banner(stringResource(Res.string.server_docker_down))
        if (failed) ErrorLine(stringResource(Res.string.server_action_failed))

        if (host != null) HostTiles(host)
        if (host != null && host.disks.isNotEmpty()) {
            SectionTitle(stringResource(Res.string.server_disks))
            NexusCard {
                host.disks.forEachIndexed { i, d ->
                    if (i > 0) androidx.compose.foundation.layout.Spacer(Modifier.padding(vertical = NexusSpace.xs))
                    val pct = if (d.total > 0) d.used / d.total * 100 else 0.0
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(if (d.label == "root") stringResource(Res.string.server_disk_root) else d.label, style = MaterialTheme.typography.bodyMedium)
                        if (!d.notMounted) Text(formatPercent(pct), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers))
                    }
                    if (d.notMounted) Text(stringResource(Res.string.server_disk_not_mounted), color = palette.danger, style = MaterialTheme.typography.bodySmall)
                    else {
                        SegmentedMeter(pct, "${d.label} ${formatPercent(pct)}")
                        Text(
                            formatBytes(d.used) + " " + stringResource(Res.string.server_of_total, formatBytes(d.total)) + " · " + stringResource(Res.string.server_free, formatBytes(d.total - d.used)),
                            style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted,
                        )
                    }
                }
            }
        }

        HistoryCharts(server, cpuMax = 100.0)

        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            SectionTitle(stringResource(Res.string.server_containers))
            if (data.dockerOk) Text(stringResource(Res.string.server_summary, running, data.containers.size), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted)
        }
        ChipChoice(SortMode.entries, sort, { sortLabel(it) }) { sortOrdinal = it.ordinal }
        groups.forEach { (project, items) ->
            NexusCard {
                if (sort == SortMode.Stack) {
                    Text(project ?: stringResource(Res.string.server_standalone), style = MaterialTheme.typography.titleSmall, color = palette.muted)
                    HorizontalDivider()
                }
                items.forEachIndexed { i, c ->
                    if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
                    ContainerRow(c, busy, onAction) { onOpen(c.name) }
                }
            }
        }
    }
}

@Composable
private fun sortLabel(m: SortMode) = stringResource(
    when (m) {
        SortMode.Stack -> Res.string.server_sort_stack
        SortMode.Cpu -> Res.string.server_cpu
        SortMode.Memory -> Res.string.server_memory
        SortMode.Name -> Res.string.server_sort_name
    },
)

@Composable
private fun Banner(text: String) {
    val p = nexusPalette()
    Surface(color = p.dangerSoft, shape = androidx.compose.foundation.shape.RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
        Text(text, color = p.danger, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(NexusSpace.md))
    }
}

@Composable
private fun HostTiles(host: HostState) {
    val memPct = if (host.memUsed != null && host.memTotal != null && host.memTotal > 0) host.memUsed / host.memTotal * 100 else null
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            Tile(Modifier.weight(1f), stringResource(Res.string.server_cpu), formatPercent(host.cpuPct), stringResource(Res.string.server_cores, host.cpuCount), host.cpuPct)
            Tile(Modifier.weight(1f), stringResource(Res.string.server_memory), formatBytes(host.memUsed), stringResource(Res.string.server_of_total, formatBytes(host.memTotal)), memPct)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            // 30–90 °C scale: CPUs throttle near 90 °C, 75 and up is worth a look.
            Tile(Modifier.weight(1f), stringResource(Res.string.server_temperature), host.tempC?.let { "${kotlin.math.round(it).toInt()}°C" } ?: "–", null, host.tempC, 30.0, 90.0, 75.0, 85.0)
            val up = host.uptimeS
            Tile(Modifier.weight(1f), stringResource(Res.string.server_uptime), uptimeText(up), host.load1?.let { stringResource(Res.string.server_load, io.github.liavnegev.nexus.data.repo.fixed(it, 2)) }, null)
        }
    }
}

@Composable
private fun uptimeText(seconds: Double?): String {
    if (seconds == null) return "–"
    val s = seconds.toLong()
    val d = s / 86400; val h = (s % 86400) / 3600; val m = (s % 3600) / 60
    return if (d > 0) stringResource(Res.string.server_dur_dh, d, h) else if (h > 0) stringResource(Res.string.server_dur_hm, h, m) else stringResource(Res.string.server_dur_m, m)
}

@Composable
private fun Tile(modifier: Modifier, label: String, value: String, detail: String?, meter: Double?, min: Double = 0.0, max: Double = 100.0, warnAt: Double = 80.0, dangerAt: Double = 90.0) {
    NexusCard(modifier) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.headlineSmall.merge(NexusNumbers))
        if (detail != null) Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (meter != null) SegmentedMeter(meter, "$label $value", min = min, max = max, warnAt = warnAt, dangerAt = dangerAt)
    }
}

/** LED plus words, so the state never depends on colour alone. */
@Composable
fun ContainerStatus(c: ContainerView) {
    val tone = statusTone(c)
    val palette = nexusPalette()
    val state = stateLabel(c.state)
    var label = state
    if (c.state == "running" && c.health != null) label += " · " + healthLabel(c.health)
    if (tone == StatusTone.Bad && c.state == "exited") label += " · " + stringResource(Res.string.server_exit_code, c.exitCode)
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Led(when (tone) { StatusTone.Good -> LedTone.Ok; StatusTone.Warning -> LedTone.Warning; StatusTone.Bad -> LedTone.Danger; StatusTone.Idle -> LedTone.Off })
        Text(label, style = MaterialTheme.typography.bodySmall, color = when (tone) { StatusTone.Bad -> palette.danger; StatusTone.Warning -> palette.warning; StatusTone.Idle -> palette.muted; else -> palette.text }, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
internal fun stateLabel(s: String) = stringResource(
    when (s) {
        "running" -> Res.string.server_state_running
        "exited" -> Res.string.server_state_exited
        "restarting" -> Res.string.server_state_restarting
        "paused" -> Res.string.server_state_paused
        "created" -> Res.string.server_state_created
        "removing" -> Res.string.server_state_removing
        else -> Res.string.server_state_dead
    },
)

@Composable
private fun healthLabel(h: String) = stringResource(
    when (h) { "healthy" -> Res.string.server_health_healthy; "unhealthy" -> Res.string.server_health_unhealthy; else -> Res.string.server_health_starting },
)

@Composable
private fun ContainerRow(c: ContainerView, busy: Boolean, onAction: (ContainerView, ContainerAction) -> Unit, onOpen: () -> Unit) {
    val palette = nexusPalette()
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(vertical = NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(c.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(c.image, style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            ContainerStatus(c)
            if (c.updateAvailable) Text(stringResource(Res.string.server_update_available), style = MaterialTheme.typography.labelMedium, color = palette.accentInk)
            Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                Text(stringResource(Res.string.server_cpu) + " " + formatPercent(c.cpuPct, 1), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted)
                Text(stringResource(Res.string.server_memory) + " " + formatBytes(c.memUsed), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted)
            }
        }
        ContainerButtons(c, busy, onAction)
    }
}

/** Start / restart / stop for one container; the panel's own stack shows a lock instead. */
@Composable
fun ContainerButtons(c: ContainerView, busy: Boolean, onAction: (ContainerView, ContainerAction) -> Unit) {
    if (c.isProtected) {
        val d = stringResource(Res.string.server_protected)
        Text("🔒", Modifier.padding(NexusSpace.sm).semantics { contentDescription = d })
        return
    }
    val up = c.state == "running" || c.state == "restarting" || c.state == "paused"
    Row {
        if (up) {
            GlyphButton("↻", stringResource(Res.string.server_restart) + " " + c.name, !busy) { onAction(c, ContainerAction.Restart) }
            GlyphButton("■", stringResource(Res.string.server_stop) + " " + c.name, !busy) { onAction(c, ContainerAction.Stop) }
        } else {
            GlyphButton("▶", stringResource(Res.string.server_start) + " " + c.name, !busy) { onAction(c, ContainerAction.Start) }
        }
    }
}

@Composable
private fun GlyphButton(glyph: String, description: String, enabled: Boolean, onClick: () -> Unit) {
    TextButton(onClick = onClick, enabled = enabled, modifier = Modifier.width(44.dp).semantics { contentDescription = description }, contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp)) {
        Text(glyph, style = MaterialTheme.typography.titleMedium)
    }
}
