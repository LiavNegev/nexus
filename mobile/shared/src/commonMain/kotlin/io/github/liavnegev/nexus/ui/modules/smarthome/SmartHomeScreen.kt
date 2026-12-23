package io.github.liavnegev.nexus.ui.modules.smarthome

import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.ui.Led
import io.github.liavnegev.nexus.ui.LedTone
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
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
import io.github.liavnegev.nexus.api.models.Entity
import io.github.liavnegev.nexus.api.models.EntityAction
import io.github.liavnegev.nexus.api.models.HaConnection
import io.github.liavnegev.nexus.api.models.Room
import io.github.liavnegev.nexus.api.models.UpdateRoomRequest
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.HaProblem
import io.github.liavnegev.nexus.data.repo.HomeAccess
import io.github.liavnegev.nexus.data.repo.HomeAccessInfo
import io.github.liavnegev.nexus.data.repo.SmartHomeRepository
import io.github.liavnegev.nexus.data.repo.isUnassigned
import io.github.liavnegev.nexus.data.repo.mergeEntity
import io.github.liavnegev.nexus.data.repo.problemOf
import io.github.liavnegev.nexus.data.repo.reorderRooms
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

private enum class Phase { Loading, Ready, Problem }

/** Native Smart home page (ADR-025): connect Home Assistant, rooms, entity controls, live updates. */
@Composable
fun SmartHomeScreen(ctx: ModuleContext) {
    val home = remember(ctx.instanceId) { SmartHomeRepository(ctx.repo!!, ctx.instanceId) }
    val scope = rememberCoroutineScope()
    var access by remember { mutableStateOf(HomeAccessInfo(if (ctx.instanceId == null) HomeAccess.Owner else HomeAccess.View, null)) }
    var connection by remember { mutableStateOf<HaConnection?>(null) }
    var rooms by remember { mutableStateOf<List<Room>>(emptyList()) }
    var phase by remember { mutableStateOf(Phase.Loading) }
    var problem by remember { mutableStateOf(HaProblem.Failed) }
    var offlineSince by remember { mutableStateOf<Long?>(null) }
    var live by remember { mutableStateOf(false) }
    var actionError by remember { mutableStateOf(false) }
    var reload by remember { mutableStateOf(0) }
    var showRooms by remember { mutableStateOf(false) }
    var confirmDisconnect by remember { mutableStateOf(false) }

    val isOwner = access.access == HomeAccess.Owner
    val canEdit = access.access != HomeAccess.View

    LaunchedEffect(home, reload) {
        // A refresh keeps the rooms on screen; only a first load or a retry shows the loader.
        if (phase != Phase.Ready) phase = Phase.Loading
        try {
            access = home.access()
            val c = home.connection()
            connection = c.value
            offlineSince = c.offlineSinceMs
            if (!c.value.configured) { phase = Phase.Ready; return@LaunchedEffect }
            val r = home.rooms()
            rooms = r.value
            offlineSince = r.offlineSinceMs ?: c.offlineSinceMs
            phase = Phase.Ready
        } catch (e: CancellationException) {
            throw e
        } catch (e: UnauthorizedException) {
            // the app signs out on its own
        } catch (e: Exception) {
            problem = problemOf(e)
            phase = Phase.Problem
        }
    }

    // Live updates while the screen is composed and the rooms are on screen.
    val streaming = phase == Phase.Ready && connection?.configured == true && offlineSince == null
    LaunchedEffect(home, streaming) {
        if (!streaming) return@LaunchedEffect
        try {
            home.stream(onOpen = { live = true }, onClosed = { live = false }, onEntity = { e -> rooms = mergeEntity(rooms, e) })
        } finally { live = false }
    }

    fun run(entity: Entity, action: EntityAction.Action, value: Double? = null, valueText: String? = null) {
        scope.launch {
            actionError = false
            try {
                val updated = if (valueText != null) home.runAction(entity.entityId, action, valueText) else home.runAction(entity.entityId, action, value)
                rooms = mergeEntity(rooms, updated)
            } catch (e: CancellationException) { throw e }
            catch (e: UnauthorizedException) { }
            catch (e: Exception) { actionError = true }
        }
    }

    suspend fun patchRoom(id: String, patch: UpdateRoomRequest): Boolean = try {
        val r = home.updateRoom(id, patch)
        rooms = rooms.map { if (it.id == id) r else it }.sortedWith(compareBy<Room> { it.sortOrder }.thenBy { it.name })
        true
    } catch (e: CancellationException) { throw e } catch (e: Exception) { false }

    val title = stringResource(Res.string.module_smartHome)
    ModuleScaffold(
        ctx, onRefresh = { reload++ }, title = title, offlineSinceMs = offlineSince,
        actions = {
            if (connection?.configured == true && phase == Phase.Ready) {
                if (canEdit && rooms.isNotEmpty()) NxIconButton(Lucide.Settings2, stringResource(Res.string.smarthome_rooms_settings), { showRooms = true })
                if (isOwner) NxIconButton(Lucide.Unplug, stringResource(Res.string.smarthome_disconnect), { confirmDisconnect = true })
            }
        },
    ) {
        val conn = connection
        LazyColumn(Modifier.fillMaxWidth(), contentPadding = androidx.compose.foundation.layout.PaddingValues(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            item {
                access.sharedBy?.let {
                    MutedText(stringResource(if (access.access == HomeAccess.Edit) Res.string.smarthome_banner_edit else Res.string.smarthome_banner_view, it))
                }
                if (conn != null && conn.configured) ConnectionLine(conn, live, !canEdit)
                if (actionError) {
                    // The web shows this as a soft warning strip, not red: the tile just did not change.
                    val p = nexusPalette()
                    Text(
                        stringResource(Res.string.smarthome_action_failed), color = p.warning, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium,
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(NexusRadius.lg)).background(p.warningSoft).padding(horizontal = 16.dp, vertical = 10.dp),
                    )
                }
            }
            when {
                phase == Phase.Loading -> item { LoadingSkeleton(SkeletonKind.Tiles) }
                phase == Phase.Problem -> item { ProblemCard(problem, isOwner && problem == HaProblem.Unauthorized, { reload++ }) { scope.launch { try { home.disconnect(); connection = null; rooms = emptyList(); reload++ } catch (e: CancellationException) { throw e } catch (e: Exception) { actionError = true } } } }
                conn == null || !conn.configured -> item {
                    if (isOwner) ConnectForm { url, token ->
                        try {
                            connection = home.saveConnection(url, token)
                            reload++
                            null
                        } catch (e: CancellationException) { throw e }
                        catch (e: ApiException) { e.code ?: "generic" }
                        catch (e: UnauthorizedException) { "generic" }
                        catch (e: Exception) { "ha_unreachable" }
                    } else NxCard { Text(stringResource(Res.string.smarthome_not_connected_viewer), fontWeight = FontWeight.SemiBold) }
                }
                rooms.isEmpty() -> item {
                    NxCard {
                        Text(stringResource(Res.string.smarthome_empty), fontWeight = FontWeight.SemiBold)
                        MutedText(stringResource(Res.string.smarthome_empty_hint))
                    }
                }
                else -> {
                    for (room in rooms.filter { !it.hidden }) {
                        item(key = "h-${room.id}") { SectionHeader(roomLabel(room), Modifier.padding(top = NexusSpace.sm)) }
                        items(room.entities, key = { "${room.id}/${it.entityId}" }) { entity ->
                            EntityTile(entity, canEdit && !io.github.liavnegev.nexus.ui.kit.LocalServerActionsBlocked.current) { action, v, t -> run(entity, action, v, t) }
                        }
                    }
                }
            }
        }
    }

    if (showRooms) RoomSettingsDialog(rooms, { id, p -> patchRoom(id, p) }, onMove = { index, delta ->
        for ((id, order) in reorderRooms(rooms, index, delta)) patchRoom(id, UpdateRoomRequest(sortOrder = order))
    }) { showRooms = false }

    if (confirmDisconnect) AlertDialog(
        onDismissRequest = { confirmDisconnect = false },
        title = { Text(stringResource(Res.string.smarthome_disconnect_title)) },
        text = { Text(stringResource(Res.string.smarthome_disconnect_confirm)) },
        confirmButton = {
            NxButton(stringResource(Res.string.smarthome_disconnect), {
                confirmDisconnect = false
                scope.launch {
                    try { home.disconnect(); connection = null; rooms = emptyList(); phase = Phase.Ready }
                    catch (e: CancellationException) { throw e } catch (e: Exception) { actionError = true }
                }
            }, variant = NxButtonVariant.Danger)
        },
        dismissButton = { NxButton(stringResource(Res.string.smarthome_cancel), { confirmDisconnect = false }, variant = NxButtonVariant.Ghost) },
    )
}

@Composable
internal fun roomLabel(room: Room): String = if (room.isUnassigned()) stringResource(Res.string.smarthome_unassigned) else room.name

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ConnectionLine(c: HaConnection, live: Boolean, viewOnly: Boolean) {
    val p = nexusPalette()
    FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalArrangement = Arrangement.spacedBy(2.dp), itemVerticalAlignment = Alignment.CenterVertically) {
        c.url?.let { Text(isolateLtr(it), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = p.muted) }
        c.haVersion?.let { Text(stringResource(Res.string.smarthome_version, it), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = p.muted) }
        if (live) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Led(LedTone.Live)
                Text(stringResource(Res.string.smarthome_live), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Medium, color = p.accentInk)
            }
        }
        if (viewOnly) Text(stringResource(Res.string.smarthome_view_only), style = MaterialTheme.typography.labelMedium, color = p.muted)
    }
}

@Composable
private fun ProblemCard(problem: HaProblem, canDisconnect: Boolean, onRetry: () -> Unit, onDisconnect: () -> Unit) {
    val (t, hint) = when (problem) {
        HaProblem.Unreachable -> stringResource(Res.string.smarthome_unreachable) to stringResource(Res.string.smarthome_unreachable_hint)
        HaProblem.Unauthorized -> stringResource(Res.string.smarthome_unauthorized) to stringResource(Res.string.smarthome_unauthorized_hint)
        HaProblem.Failed -> stringResource(Res.string.smarthome_failed) to null
    }
    NxCard(spacing = 8.dp) {
        Text(t, fontWeight = FontWeight.SemiBold)
        hint?.let { MutedText(it) }
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            NxButton(stringResource(Res.string.smarthome_retry), onRetry, variant = NxButtonVariant.Outline, icon = Lucide.RotateCw)
            if (canDisconnect) NxButton(stringResource(Res.string.smarthome_disconnect), onDisconnect, variant = NxButtonVariant.Ghost)
        }
    }
}
