package io.github.liavnegev.nexus.ui.modules.shared

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.error_generic
import io.github.liavnegev.nexus.resources.retry
import io.github.liavnegev.nexus.resources.shared_cancel
import io.github.liavnegev.nexus.resources.shared_password
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxSegmented
import io.github.liavnegev.nexus.ui.kit.NxTextField
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.kit.MutedText as NxMuted
import io.github.liavnegev.nexus.theme.nexusPalette
import org.jetbrains.compose.resources.stringResource

/* Small pieces the M4 pages (server, apps, admin, notifications, shared, account) have in common. */

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) = SectionHeader(text, modifier)

@Composable
fun MutedText(text: String, modifier: Modifier = Modifier) = NxMuted(text, modifier)

/** The web's segmented control (a pill group); the chosen option is the one highlighted item. */
@Composable
fun <T> ChipChoice(options: List<T>, selected: T, label: @Composable (T) -> String, onSelect: (T) -> Unit) {
    NxSegmented(options.map { it to label(it) }, selected, onSelect)
}

/** Red text line for a failed action. */
@Composable
fun ErrorLine(text: String, modifier: Modifier = Modifier) =
    Text(text, color = nexusPalette().danger, style = MaterialTheme.typography.bodyMedium, modifier = modifier)

/** The web's LoadError: a soft danger row with an icon, the message and an outline Retry. */
@Composable
fun FailedBlock(onRetry: () -> Unit, message: String = stringResource(Res.string.error_generic)) {
    val p = nexusPalette()
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(NexusRadius.lg)).background(p.dangerSoft)
            .border(1.dp, p.danger.copy(alpha = 0.4f), RoundedCornerShape(NexusRadius.lg)).padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Lucide.CircleAlert, null, tint = p.danger, modifier = Modifier.size(16.dp))
        Text(message, style = MaterialTheme.typography.bodyMedium, color = p.text, modifier = Modifier.weight(1f))
        NxButton(stringResource(Res.string.retry), onRetry, variant = NxButtonVariant.Outline, icon = Lucide.RotateCw)
    }
}

/** Scrolling column with the page padding every M4 screen uses. */
@Composable
fun PageColumn(modifier: Modifier = Modifier, content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(NexusSpace.lg),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.lg),
    ) { content() }
}

/** Confirmation dialog for a destructive or disruptive step (stop/restart, revoke...). */
@Composable
fun ConfirmDialog(
    title: String,
    body: String?,
    confirmLabel: String,
    danger: Boolean = false,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = nexusPalette().surface,
        shape = RoundedCornerShape(NexusRadius.xl),
        title = { Text(title, style = NexusType.cardTitle(title), color = nexusPalette().text) },
        text = body?.let { { Text(it, style = MaterialTheme.typography.bodyMedium, color = nexusPalette().muted) } },
        confirmButton = {
            NxButton(confirmLabel, onConfirm, variant = if (danger) NxButtonVariant.Danger else NxButtonVariant.Primary)
        },
        dismissButton = { NxButton(stringResource(Res.string.shared_cancel), onDismiss, variant = NxButtonVariant.Ghost) },
    )
}

/**
 * Asks for the admin's own password before a sensitive step (install, uninstall, delete user,
 * turn off someone's two-step sign-in). [error] is shown under the field; [busy] disables the button.
 */
@Composable
fun PasswordDialog(
    title: String,
    body: String?,
    confirmLabel: String,
    error: String?,
    busy: Boolean,
    danger: Boolean = false,
    onConfirm: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var password by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        containerColor = nexusPalette().surface,
        shape = RoundedCornerShape(NexusRadius.xl),
        title = { Text(title, style = NexusType.cardTitle(title), color = nexusPalette().text) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                body?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = nexusPalette().muted) }
                NxTextField(
                    value = password,
                    onValueChange = { password = it.take(256) },
                    label = stringResource(Res.string.shared_password),
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                )
                if (error != null) ErrorLine(error)
            }
        },
        confirmButton = {
            NxButton(confirmLabel, { onConfirm(password) }, variant = if (danger) NxButtonVariant.Danger else NxButtonVariant.Primary, enabled = !busy && password.isNotEmpty())
        },
        dismissButton = { NxButton(stringResource(Res.string.shared_cancel), onDismiss, variant = NxButtonVariant.Ghost, enabled = !busy) },
    )
}
