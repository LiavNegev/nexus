package io.github.liavnegev.nexus.ui.modules.server

import io.github.liavnegev.nexus.ui.ContainerLogo
import io.github.liavnegev.nexus.ui.kit.FitText
import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxDivider
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.kit.NxSegmented
import io.github.liavnegev.nexus.ui.RemoteState
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import io.github.liavnegev.nexus.ui.modules.shared.ConfirmDialog
import io.github.liavnegev.nexus.ui.modules.shared.FailedBlock
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Clock
import kotlin.time.Instant
import io.github.liavnegev.nexus.ui.rememberChoice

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
    val control = rememberServerControl(repo) { overview.refresh() }
    // While an update or a reboot has the server away, only the job is asked for: a failed read here
    // would mark the whole app offline for an outage that was planned.
    LaunchedEffect(overview, control) { while (true) { if (!control.serverAway) overview.refresh(); delay(10_000) } }
    val refresh = { control.refresh(); if (!control.serverAway) overview.refresh() }
    val openStore = { ctx.app.navigate(io.github.liavnegev.nexus.Screen.Module(io.github.liavnegev.nexus.ui.modules.Destination.APPS)) }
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

    ModuleScaffold(ctx, onRefresh = refresh, title = title, offlineSinceMs = overview.offlineSinceMs) {
        val data = overview.data
        if (data == null) {
            // The app was opened during an update: the job is all there is to show.
            if (control.tracker.jobId != null) PageColumn { JobCard(control.tracker); if (overview.failed && !control.serverAway) FailedBlock(refresh) }
            else if (overview.failed) FailedBlock(refresh) else LoadingSkeleton(SkeletonKind.Dashboard, Modifier.padding(NexusSpace.lg))
        } else {
            val open = openName?.let { n -> data.containers.firstOrNull { it.name == n } }
            // Reopened on a container that was removed since: back to the list.
            LaunchedEffect(open == null) { if (openName != null && open == null && data.dockerOk) ctx.app.restoredIsGone(ctx.instanceId) }
            if (openName != null) {
                ContainerDetail(server, control, openName, open, data.dockerOk, busy, failed, request, openStore)
            } else {
                Dashboard(server, control, data, busy, failed, request, openStore) { ctx.app.navigate(io.github.liavnegev.nexus.Screen.Module(io.github.liavnegev.nexus.ui.modules.Destination.SERVER, CONTAINER_PREFIX + it)) }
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
    control: ServerControl,
    data: io.github.liavnegev.nexus.data.repo.ServerOverview,
    busy: Boolean,
    failed: Boolean,
    onAction: (ContainerView, ContainerAction) -> Unit,
    onOpenStore: () -> Unit,
    onOpen: (String) -> Unit,
) {
    val host = data.host
    val palette = nexusPalette()
    var sortOrdinal by rememberChoice("server.sort", 0, SortMode.entries.indices.toList())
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

    ControlPage(control) {
        JobCard(control.tracker)
        val sampled = host?.let { runCatching { Instant.parse(it.sampledAt) }.getOrNull() }
        Text(
            if (sampled != null) stringResource(Res.string.server_updated, formatInstant(sampled)) else stringResource(Res.string.server_waiting),
            style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted,
        )
        if (sampled != null && Clock.System.now().toEpochMilliseconds() - sampled.toEpochMilliseconds() > STALE_MS) {
            Banner(stringResource(Res.string.server_stale, formatInstant(sampled)))
        }
        if (!data.dockerOk) Banner(stringResource(Res.string.server_docker_down))
        if (failed) Banner(stringResource(Res.string.server_action_failed))

        if (host != null) HostTiles(host)
        if (host != null && host.disks.isNotEmpty()) {
            SectionHeader(stringResource(Res.string.server_disks))
            NxCard {
                host.disks.forEachIndexed { i, d ->
                    if (i > 0) androidx.compose.foundation.layout.Spacer(Modifier.padding(vertical = NexusSpace.xs))
                    val pct = if (d.total > 0) d.used / d.total * 100 else 0.0
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(if (d.label == "root") stringResource(Res.string.server_disk_root) else isolateLtr(d.label), style = MaterialTheme.typography.bodyMedium, fontWeight = androidx.compose.ui.text.font.FontWeight.Medium)
                        if (!d.notMounted) Text(formatPercent(pct), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers))
                    }
                    if (d.notMounted) Text(stringResource(Res.string.server_disk_not_mounted), color = palette.danger, style = MaterialTheme.typography.bodySmall)
                    else {
                        SegmentedMeter(pct, "${d.label} ${formatPercent(pct)}")
                        Text(
                            ltrBytes(d.used) + " " + stringResource(Res.string.server_of_total, ltrBytes(d.total)) + " · " + stringResource(Res.string.server_free, ltrBytes(d.total - d.used)),
                            style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted,
                        )
                    }
                }
            }
        }

        HistoryCharts(server, cpuMax = 100.0, paused = { control.serverAway })

        UpdatesSection(control, onOpenStore)

        SectionHeader(stringResource(Res.string.server_containers)) {
            if (data.dockerOk) Text(stringResource(Res.string.server_summary, running, data.containers.size), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted)
        }
        NxSegmented(SortMode.entries.map { it to sortLabel(it) }, sort, onSelect = { sortOrdinal = it.ordinal })
        groups.forEach { (project, items) ->
            NxCard {
                if (sort == SortMode.Stack) {
                    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
                        project?.let { data.stackIcons[it] }?.let { ContainerLogo(it, project, 18.dp) }
                        Text(project ?: stringResource(Res.string.server_standalone), style = io.github.liavnegev.nexus.theme.NexusType.label, color = palette.muted)
                    }
                    NxDivider()
                }
                items.forEachIndexed { i, c ->
                    if (i > 0) NxDivider()
                    ContainerRow(c, busy, onAction) { onOpen(c.name) }
                }
            }
        }

        PowerSection(control)
    }
}

/** [PageColumn] that scrolls up to the job card when a job is started from further down the page. */
@Composable
internal fun ControlPage(control: ServerControl, content: @Composable ColumnScope.() -> Unit) {
    val scroll = rememberScrollState()
    val seen = remember(control) { control.started }
    LaunchedEffect(control.started) { if (control.started != seen) scroll.animateScrollTo(0) }
    Column(
        Modifier.fillMaxWidth().verticalScroll(scroll).padding(NexusSpace.lg),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.lg),
        content = content,
    )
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
    Surface(color = p.dangerSoft, shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            androidx.compose.material3.Icon(Lucide.CircleAlert, null, tint = p.danger, modifier = Modifier.size(16.dp))
            Text(text, color = p.text, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun HostTiles(host: HostState) {
    val memPct = if (host.memUsed != null && host.memTotal != null && host.memTotal > 0) host.memUsed / host.memTotal * 100 else null
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            Tile(Modifier.weight(1f), stringResource(Res.string.server_cpu), formatPercent(host.cpuPct), stringResource(Res.string.server_cores, host.cpuCount), host.cpuPct)
            Tile(Modifier.weight(1f), stringResource(Res.string.server_memory), ltrBytes(host.memUsed), stringResource(Res.string.server_of_total, ltrBytes(host.memTotal)), memPct)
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
    NxCard(modifier, padding = PaddingValues(16.dp), spacing = 8.dp) {
        Text(label, style = io.github.liavnegev.nexus.theme.NexusType.label, color = nexusPalette().muted)
        // A long value (uptime "7 d 4 h") steps down a size so it stays on one line in a half-width tile.
        val kpi = io.github.liavnegev.nexus.theme.NexusType.kpi
        FitText(value, if (value.length > 6) kpi.copy(fontSize = 24.sp, lineHeight = 28.sp) else kpi)
        if (detail != null) Text(detail, style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted)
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
        ContainerLogo(c.icon, c.name, 28.dp)
        // No gap before the buttons: their round touch areas already leave one, and the text needs the room.
        Column(Modifier.weight(1f).padding(start = NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(c.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(c.image, style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            ContainerStatus(c)
            if (c.updateAvailable) Text(stringResource(Res.string.server_update_available), style = MaterialTheme.typography.labelMedium, color = palette.accentInk)
            // A figure never breaks inside: when the two do not fit side by side, memory takes its own line.
            FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                val style = MaterialTheme.typography.bodySmall.merge(NexusNumbers)
                Text(stringResource(Res.string.server_cpu) + " " + formatPercent(c.cpuPct, 1), style = style, color = palette.muted, maxLines = 1, softWrap = false)
                Text(stringResource(Res.string.server_memory) + " " + ltrBytes(c.memUsed), style = style, color = palette.muted, maxLines = 1, softWrap = false)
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
        androidx.compose.material3.Icon(Lucide.Lock, d, tint = nexusPalette().muted, modifier = Modifier.padding(NexusSpace.sm).size(18.dp))
        return
    }
    val up = c.state == "running" || c.state == "restarting" || c.state == "paused"
    Row {
        if (up) {
            NxIconButton(Lucide.RotateCw, stringResource(Res.string.server_restart) + " " + c.name, { onAction(c, ContainerAction.Restart) }, enabled = !busy)
            NxIconButton(Lucide.Square, stringResource(Res.string.server_stop) + " " + c.name, { onAction(c, ContainerAction.Stop) }, enabled = !busy)
        } else {
            NxIconButton(Lucide.Play, stringResource(Res.string.server_start) + " " + c.name, { onAction(c, ContainerAction.Start) }, enabled = !busy)
        }
    }
}
