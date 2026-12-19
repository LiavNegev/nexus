package io.github.liavnegev.nexus.update

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.ui.NexusCard
import org.jetbrains.compose.resources.stringResource

/** The "Updates" card for Settings: installed version, check, download + install, automatic-check switch. */
@Composable
fun UpdatesSection(
    state: UpdateUiState,
    onCheck: () -> Unit,
    onInstall: () -> Unit,
    onToggleAuto: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    NexusCard(modifier = modifier, title = stringResource(Res.string.update_title)) {
        Text(stringResource(Res.string.update_installed, state.installedVersion), style = MaterialTheme.typography.bodyMedium)
        val latest = state.latest
        when {
            state.downloadProgress != null -> {
                Text(stringResource(Res.string.update_downloading), style = MaterialTheme.typography.bodyMedium)
                val p = state.downloadProgress
                if (p >= 0f) LinearProgressIndicator(progress = { p }, modifier = Modifier.fillMaxWidth())
                else LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            }
            state.installing -> Text(stringResource(Res.string.update_installing), style = MaterialTheme.typography.bodyMedium)
            latest != null -> {
                Text(stringResource(Res.string.update_available, latest.versionName), style = MaterialTheme.typography.titleSmall)
                latest.notes?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                Button(onClick = onInstall, modifier = Modifier.fillMaxWidth()) { Text(stringResource(Res.string.update_install)) }
            }
            state.upToDate -> Text(stringResource(Res.string.update_up_to_date), style = MaterialTheme.typography.bodyMedium)
        }
        state.error?.let {
            Text(
                stringResource(
                    when (it) {
                        UpdateError.Network -> Res.string.update_error_network
                        UpdateError.NotPublished -> Res.string.update_error_not_published
                        UpdateError.Server -> Res.string.update_error_server
                        UpdateError.Download -> Res.string.update_error_download
                        UpdateError.Verify -> Res.string.update_error_verify
                        UpdateError.Permission -> Res.string.update_error_permission
                        UpdateError.Install -> Res.string.update_error_install
                    },
                ),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
        val busy = state.checking || state.downloadProgress != null || state.installing
        OutlinedButton(onClick = onCheck, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(if (state.checking) Res.string.update_checking else Res.string.update_check))
        }
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(NexusSpace.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(Res.string.update_auto), style = MaterialTheme.typography.bodyMedium)
                Text(
                    stringResource(Res.string.update_auto_hint),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Switch(checked = state.autoCheck, onCheckedChange = onToggleAuto)
        }
    }
}
