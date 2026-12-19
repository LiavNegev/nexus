package io.github.liavnegev.nexus.ui.modules.smarthome

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import io.github.liavnegev.nexus.ui.NexusCard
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
        phase = Phase.Loading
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
        ctx, title = title, offlineSinceMs = offlineSince,
        actions = {
            if (connection?.configured == true && phase == Phase.Ready) {
                if (canEdit && rooms.isNotEmpty()) TextButton(onClick = { showRooms = true }) { Text(stringResource(Res.string.smarthome_rooms_settings)) }
                if (isOwner) TextButton(onClick = { confirmDisconnect = true }) { Text(stringResource(Res.string.smarthome_disconnect)) }
            }
        },
    ) {
        val conn = connection
        LazyColumn(Modifier.fillMaxWidth(), contentPadding = androidx.compose.foundation.layout.PaddingValues(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            item {
                access.sharedBy?.let {
                    Text(
                        stringResource(if (access.access == HomeAccess.Edit) Res.string.smarthome_banner_edit else Res.string.smarthome_banner_view, it),
                        style = MaterialTheme.typography.labelLarge,
                    )
                }
                if (conn != null && conn.configured) ConnectionLine(conn, live, !canEdit)
                if (actionError) Text(stringResource(Res.string.smarthome_action_failed), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
            }
            when {
                phase == Phase.Loading -> item { Text(stringResource(Res.string.smarthome_loading), color = MaterialTheme.colorScheme.onSurfaceVariant) }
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
                    } else NexusCard { Text(stringResource(Res.string.smarthome_not_connected_viewer)) }
                }
                rooms.isEmpty() -> item {
                    NexusCard(title = stringResource(Res.string.smarthome_empty)) { Text(stringResource(Res.string.smarthome_empty_hint), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
                else -> {
                    for (room in rooms.filter { !it.hidden }) {
                        item(key = "h-${room.id}") { Text(roomLabel(room), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = NexusSpace.sm)) }
                        items(room.entities, key = { "${room.id}/${it.entityId}" }) { entity ->
                            EntityTile(entity, canEdit) { action, v, t -> run(entity, action, v, t) }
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
            TextButton(onClick = {
                confirmDisconnect = false
                scope.launch {
                    try { home.disconnect(); connection = null; rooms = emptyList(); phase = Phase.Ready }
                    catch (e: CancellationException) { throw e } catch (e: Exception) { actionError = true }
                }
            }) { Text(stringResource(Res.string.smarthome_disconnect)) }
        },
        dismissButton = { TextButton(onClick = { confirmDisconnect = false }) { Text(stringResource(Res.string.smarthome_cancel)) } },
    )
}

@Composable
internal fun roomLabel(room: Room): String = if (room.isUnassigned()) stringResource(Res.string.smarthome_unassigned) else room.name

@Composable
private fun ConnectionLine(c: HaConnection, live: Boolean, viewOnly: Boolean) {
    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.CenterVertically) {
        c.url?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        c.haVersion?.let { Text(stringResource(Res.string.smarthome_version, it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        if (live) {
            io.github.liavnegev.nexus.ui.Led(io.github.liavnegev.nexus.ui.LedTone.Live)
            Text(stringResource(Res.string.smarthome_live), style = MaterialTheme.typography.labelMedium, color = io.github.liavnegev.nexus.theme.nexusPalette().accentInk)
        }
        if (viewOnly) Text(stringResource(Res.string.smarthome_view_only), style = MaterialTheme.typography.labelMedium)
    }
}

@Composable
private fun ProblemCard(problem: HaProblem, canDisconnect: Boolean, onRetry: () -> Unit, onDisconnect: () -> Unit) {
    val (t, hint) = when (problem) {
        HaProblem.Unreachable -> stringResource(Res.string.smarthome_unreachable) to stringResource(Res.string.smarthome_unreachable_hint)
        HaProblem.Unauthorized -> stringResource(Res.string.smarthome_unauthorized) to stringResource(Res.string.smarthome_unauthorized_hint)
        HaProblem.Failed -> stringResource(Res.string.smarthome_failed) to null
    }
    NexusCard(title = t) {
        hint?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            OutlinedButton(onClick = onRetry) { Text(stringResource(Res.string.smarthome_retry)) }
            if (canDisconnect) TextButton(onClick = onDisconnect) { Text(stringResource(Res.string.smarthome_disconnect)) }
        }
    }
}
