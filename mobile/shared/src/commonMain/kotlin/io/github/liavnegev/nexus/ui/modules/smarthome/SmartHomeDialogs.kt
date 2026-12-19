package io.github.liavnegev.nexus.ui.modules.smarthome

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.api.models.Room
import io.github.liavnegev.nexus.api.models.UpdateRoomRequest
import io.github.liavnegev.nexus.data.repo.isUnassigned
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.NxTextField
import io.github.liavnegev.nexus.theme.NexusType
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

/** "192.168.1.10:8123" becomes "http://192.168.1.10:8123"; an address with a scheme is kept. */
internal fun withScheme(input: String): String {
    val t = input.trim()
    return if (t.contains("://") || t.isEmpty()) t else "http://$t"
}

/** Owner-only form: URL + long-lived token entered in the app. [submit] returns an error code or null. */
@Composable
internal fun ConnectForm(submit: suspend (url: String, token: String) -> String?) {
    var url by remember { mutableStateOf("") }
    var token by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    NxCard {
        val connectTitle = stringResource(Res.string.smarthome_connect_title)
        Text(connectTitle, style = NexusType.cardTitle(connectTitle))
        Text(stringResource(Res.string.smarthome_connect_intro), color = MaterialTheme.colorScheme.onSurfaceVariant)
        NxTextField(
            url, { url = it }, Modifier.fillMaxWidth(), singleLine = true,
            label = stringResource(Res.string.smarthome_connect_url),
            placeholder = "192.168.1.10:8123",
            supportingText = stringResource(Res.string.smarthome_connect_url_help),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
        )
        NxTextField(
            token, { token = it }, Modifier.fillMaxWidth(), singleLine = true,
            label = stringResource(Res.string.smarthome_connect_token),
            supportingText = stringResource(Res.string.smarthome_connect_token_help),
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        )
        error?.let {
            Text(
                when (it) {
                    "invalid_url" -> stringResource(Res.string.smarthome_err_invalid_url)
                    "invalid_body" -> stringResource(Res.string.smarthome_err_invalid_body)
                    "ha_unreachable" -> stringResource(Res.string.smarthome_err_ha_unreachable)
                    "ha_unauthorized" -> stringResource(Res.string.smarthome_err_ha_unauthorized)
                    else -> stringResource(Res.string.smarthome_err_generic)
                },
                color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium,
            )
        }
        NxButton(
            stringResource(if (busy) Res.string.smarthome_connect_saving else Res.string.smarthome_connect_submit),
            onClick = {
                busy = true; error = null
                scope.launch {
                    val e = submit(withScheme(url), token.trim())
                    busy = false
                    error = e
                }
            },
            enabled = !busy && url.isNotBlank() && token.isNotBlank(),
        )
    }
}

/** Rename, hide and reorder rooms. Only Nexus's own display settings change, never Home Assistant. */
@Composable
internal fun RoomSettingsDialog(
    rooms: List<Room>,
    patch: suspend (String, UpdateRoomRequest) -> Boolean,
    onMove: suspend (index: Int, delta: Int) -> Unit,
    onClose: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(Res.string.smarthome_rooms_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                Text(stringResource(Res.string.smarthome_rooms_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                LazyColumn(Modifier.heightIn(max = 420.dp), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    itemsIndexed(rooms, key = { _, r -> r.id }) { index, room ->
                        val label = if (room.isUnassigned()) stringResource(Res.string.smarthome_unassigned) else room.name
                        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.xs), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                            Column {
                                NxIconButton(Lucide.ChevronUp, stringResource(Res.string.smarthome_rooms_move_up), { busy = true; scope.launch { onMove(index, -1); busy = false } }, enabled = !busy && index > 0)
                                NxIconButton(Lucide.ChevronDown, stringResource(Res.string.smarthome_rooms_move_down), { busy = true; scope.launch { onMove(index, 1); busy = false } }, enabled = !busy && index < rooms.lastIndex)
                            }
                            var name by remember(room.id, label) { mutableStateOf(label) }
                            NxTextField(
                                name, { name = it }, Modifier.weight(1f).onFocusChanged { f ->
                                    val v = name.trim()
                                    if (!f.isFocused && v != label) scope.launch { patch(room.id, UpdateRoomRequest(name = v.ifEmpty { null })) }
                                },
                                singleLine = true, label = stringResource(Res.string.smarthome_rooms_rename),
                            )
                            Switch(checked = !room.hidden, onCheckedChange = { scope.launch { patch(room.id, UpdateRoomRequest(hidden = !room.hidden)) } })
                        }
                    }
                }
            }
        },
        confirmButton = { NxButton(stringResource(Res.string.smarthome_rooms_close), onClose, variant = NxButtonVariant.Ghost) },
    )
}
