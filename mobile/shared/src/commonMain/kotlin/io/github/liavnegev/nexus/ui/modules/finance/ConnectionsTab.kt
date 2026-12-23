@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.finance

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.FlowRow
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import io.github.liavnegev.nexus.data.repo.FINANCE_PROVIDERS
import io.github.liavnegev.nexus.data.repo.FinanceConnection
import io.github.liavnegev.nexus.data.repo.FinanceProvider
import io.github.liavnegev.nexus.data.repo.FinanceState
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.parseInstantOrNull
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

@Composable
private fun providerName(id: String) = stringResource(
    when (id) {
        "yahav" -> Res.string.finance_provider_yahav; "visaCal" -> Res.string.finance_provider_visaCal
        "max" -> Res.string.finance_provider_max; else -> Res.string.finance_provider_meitav
    },
)

private fun fieldLabel(name: String): StringResource = when (name) {
    "nationalID" -> Res.string.finance_field_nationalID; "password" -> Res.string.finance_field_password; else -> Res.string.finance_field_username
}

@Composable
internal fun ConnectionsTab(model: FinanceModel, state: FinanceState, snackbar: SnackbarHostState) {
    val scope = rememberCoroutineScope()
    var adding by remember { mutableStateOf(state.connections.isEmpty()) }
    val network = stringResource(Res.string.finance_request_network)
    val failed = stringResource(Res.string.finance_request_failed)
    /** Runs a write and reports a failure in the snackbar; true on success. */
    suspend fun run(block: suspend () -> FinanceState): Boolean {
        val e = model.mutate(block)
        if (e != null) snackbar.showSnackbar(if (e == RequestError.Network) network else failed)
        return e == null
    }

    Column(Modifier.verticalScroll(rememberScrollState()).padding(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        MutedText(stringResource(Res.string.finance_connections_intro))
        state.connections.forEach { c ->
            ConnectionCard(c, run = { block -> run(block) }, model = model)
        }
        if (adding) {
            ConnectionForm(
                onCancel = if (state.connections.isNotEmpty()) ({ adding = false }) else null,
                onSubmit = { provider, label, creds ->
                    if (run { model.repo.addConnection(provider.id, label, creds) }) adding = false
                },
            )
        } else {
            NxButton(stringResource(Res.string.finance_add_connection), { adding = true }, modifier = Modifier.align(Alignment.Start), icon = Lucide.Plus)
        }
    }
    @Suppress("UNUSED_VARIABLE") val keep = scope
}

@Composable
private fun ConnectionCard(c: FinanceConnection, run: suspend (suspend () -> FinanceState) -> Boolean, model: FinanceModel) {
    val scope = rememberCoroutineScope()
    val palette = nexusPalette()
    var editing by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    val provider = FINANCE_PROVIDERS.firstOrNull { it.id == c.provider }
    val errorKey = when (c.lastErrorType) {
        "invalid_credentials" -> Res.string.finance_err_invalid_credentials; "change_password" -> Res.string.finance_err_change_password
        "blocked" -> Res.string.finance_err_blocked; "timeout" -> Res.string.finance_err_timeout; "otp_required" -> Res.string.finance_err_otp_required
        "provider_error" -> Res.string.finance_err_provider_error; else -> Res.string.finance_err_unknown
    }
    NxCard {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f)) {
                Text(c.label, style = NexusType.cardTitle(c.label))
                MutedText(providerName(c.provider) + if (provider?.experimental == true) " · " + stringResource(Res.string.finance_experimental) else "")
            }
            // The web's StatusLine: an icon (spinning while a sync runs) and the status in its tone.
            val tone = when (c.status) { "ok" -> palette.success; "error" -> palette.danger; else -> palette.muted }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                val icon = when { c.working -> Lucide.LoaderCircle; c.status == "ok" -> Lucide.CircleCheck; c.status == "error" -> Lucide.CircleAlert; else -> Lucide.CircleDashed }
                Icon(icon, null, tint = tone, modifier = Modifier.size(16.dp))
                Text(
                    stringResource(when (c.status) {
                        "queued" -> Res.string.finance_status_queued; "syncing" -> Res.string.finance_status_syncing
                        "ok" -> Res.string.finance_status_ok; "error" -> Res.string.finance_status_error; else -> Res.string.finance_status_idle
                    }),
                    style = MaterialTheme.typography.labelLarge, color = tone,
                )
            }
        }
        if (c.status == "error") {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(NexusRadius.lg)).background(palette.dangerSoft).padding(horizontal = 12.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(stringResource(errorKey), style = MaterialTheme.typography.labelLarge, color = palette.danger)
                c.lastErrorMessage?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = palette.danger) }
            }
        }
        val last = parseInstantOrNull(c.lastSuccessAt)
        Text(
            if (last != null) stringResource(Res.string.finance_last_success, formatInstant(last)) else stringResource(Res.string.finance_never_synced),
            style = MaterialTheme.typography.bodySmall, color = palette.muted,
        )
        if (editing && provider != null) {
            CredentialFields(provider, stringResource(Res.string.finance_save_and_sync), onCancel = { editing = false }) { creds ->
                run { model.repo.updateCredentials(c.id, creds) }
                editing = false
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                // Whole labels: the second button moves under the first when both do not fit.
                FlowRow(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    NxButton(stringResource(Res.string.finance_sync_now), { scope.launch { run { model.repo.syncNow(c.id) } } }, variant = NxButtonVariant.Outline, enabled = !c.working, icon = Lucide.RefreshCw)
                    NxButton(stringResource(Res.string.finance_update_login), { editing = true }, variant = NxButtonVariant.Outline)
                }
                NxIconButton(Lucide.Trash2, stringResource(Res.string.finance_delete) + ": " + c.label, onClick = { confirmDelete = true }, tint = palette.muted)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                Switch(checked = c.autoSync, onCheckedChange = { on -> scope.launch { run { model.repo.setAutoSync(c.id, on) } } })
                Text(stringResource(Res.string.finance_auto_sync), style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            containerColor = palette.surface,
            text = { Text(stringResource(Res.string.finance_delete_confirm, c.label)) },
            confirmButton = {
                NxButton(stringResource(Res.string.finance_delete), { confirmDelete = false; scope.launch { run { model.repo.delete(c.id) } } }, variant = NxButtonVariant.Danger)
            },
            dismissButton = { NxButton(stringResource(Res.string.finance_cancel), { confirmDelete = false }, variant = NxButtonVariant.Ghost) },
        )
    }
}

@Composable
private fun ConnectionForm(onCancel: (() -> Unit)?, onSubmit: suspend (FinanceProvider, String, Map<String, String>) -> Unit) {
    val scope = rememberCoroutineScope()
    var providerId by remember { mutableStateOf(FINANCE_PROVIDERS.first().id) }
    var label by remember { mutableStateOf("") }
    var menu by remember { mutableStateOf(false) }
    val provider = FINANCE_PROVIDERS.first { it.id == providerId }
    NxCard {
        CardTitle(stringResource(Res.string.finance_add_connection))
        Text(stringResource(Res.string.finance_provider), style = NexusType.label, color = nexusPalette().muted)
        Box {
            NxButton(
                providerName(provider.id) + if (provider.experimental) " (" + stringResource(Res.string.finance_experimental) + ")" else "",
                { menu = true }, variant = NxButtonVariant.Outline, icon = Lucide.ChevronDown, fullWidth = true,
            )
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                FINANCE_PROVIDERS.forEach { p ->
                    DropdownMenuItem(text = { Text(providerName(p.id)) }, onClick = { providerId = p.id; menu = false })
                }
            }
        }
        if (provider.experimental) Text(stringResource(Res.string.finance_experimental_note), style = MaterialTheme.typography.bodySmall, color = nexusPalette().warning)
        val defaultLabel = providerName(provider.id)
        NxTextField(
            value = label, onValueChange = { label = it.take(60) }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            label = stringResource(Res.string.finance_label), placeholder = defaultLabel,
        )
        // Switching institution gives a fresh, empty form.
        androidx.compose.runtime.key(provider.id) {
            CredentialFields(provider, stringResource(Res.string.finance_save_and_sync), onCancel = onCancel) { creds ->
                onSubmit(provider, label.trim().ifEmpty { defaultLabel }, creds)
            }
        }
        @Suppress("UNUSED_VARIABLE") val keep = scope
    }
}

/** The login fields of one provider. Values go straight to the server and are not kept afterwards. */
@Composable
private fun CredentialFields(provider: FinanceProvider, submitLabel: String, onCancel: (() -> Unit)?, onSubmit: suspend (Map<String, String>) -> Unit) {
    val scope = rememberCoroutineScope()
    val values = remember { mutableStateOf(mapOf<String, String>()) }
    var busy by remember { mutableStateOf(false) }
    provider.fields.forEach { f ->
        NxTextField(
            value = values.value[f.name].orEmpty(),
            onValueChange = { values.value = values.value + (f.name to it.take(200)) },
            singleLine = true, modifier = Modifier.fillMaxWidth(),
            label = stringResource(fieldLabel(f.name)),
            visualTransformation = if (f.secret) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(keyboardType = if (f.secret) KeyboardType.Password else KeyboardType.Text, autoCorrectEnabled = false),
        )
    }
    Text(stringResource(Res.string.finance_credentials_note), style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted)
    val ready = provider.fields.all { values.value[it.name].orEmpty().isNotEmpty() }
    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        NxButton(submitLabel, {
            busy = true
            scope.launch {
                try { onSubmit(provider.fields.associate { it.name to values.value[it.name].orEmpty() }) } finally { busy = false }
            }
        }, enabled = ready && !busy)
        if (onCancel != null) NxButton(stringResource(Res.string.finance_cancel), onCancel, variant = NxButtonVariant.Outline)
    }
}
