package io.github.liavnegev.nexus.update

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.SettingsCard
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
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
    SettingsCard(title = stringResource(Res.string.update_title)) {
        val p = nexusPalette()
        MutedText(stringResource(Res.string.update_installed, state.installedVersion))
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
                NxButton(stringResource(Res.string.update_install), onClick = onInstall, fullWidth = true)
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
                color = p.danger,
            )
        }
        val busy = state.checking || state.downloadProgress != null || state.installing
        NxButton(
            stringResource(if (state.checking) Res.string.update_checking else Res.string.update_check),
            onClick = onCheck, variant = NxButtonVariant.Outline, enabled = !busy, fullWidth = true,
        )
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
                    color = p.muted,
                )
            }
            Switch(
                checked = state.autoCheck, onCheckedChange = onToggleAuto,
                colors = SwitchDefaults.colors(checkedTrackColor = p.accent, checkedThumbColor = p.accentFg, uncheckedTrackColor = p.surface2, uncheckedThumbColor = p.muted, uncheckedBorderColor = p.border),
            )
        }
    }
}
