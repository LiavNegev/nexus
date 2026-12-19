package io.github.liavnegev.nexus.ui.modules.shared

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import org.jetbrains.compose.resources.stringResource

/* Small pieces the M4 pages (server, apps, admin, notifications, shared, account) have in common. */

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) =
    Text(text, style = MaterialTheme.typography.titleMedium, modifier = modifier)

@Composable
fun MutedText(text: String, modifier: Modifier = Modifier) =
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = modifier)

/** A selectable row of chips (the web's segmented control). The selected chip is the one orange thing. */
@Composable
fun <T> ChipChoice(options: List<T>, selected: T, label: @Composable (T) -> String, onSelect: (T) -> Unit) {
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        options.forEach { o -> FilterChip(selected = o == selected, onClick = { onSelect(o) }, label = { Text(label(o)) }) }
    }
}

/** Red text line for a failed action. */
@Composable
fun ErrorLine(text: String, modifier: Modifier = Modifier) =
    Text(text, color = nexusPalette().danger, style = MaterialTheme.typography.bodyMedium, modifier = modifier)

@Composable
fun FailedBlock(onRetry: () -> Unit, message: String = stringResource(Res.string.error_generic)) {
    Column(Modifier.fillMaxWidth().padding(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(message, color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedButton(onClick = onRetry) { Text(stringResource(Res.string.retry)) }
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
        title = { Text(title) },
        text = body?.let { { Text(it) } },
        confirmButton = {
            TextButton(onClick = onConfirm) {
                Text(confirmLabel, color = if (danger) nexusPalette().danger else MaterialTheme.colorScheme.primary)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(Res.string.shared_cancel)) } },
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
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                body?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it.take(256) },
                    label = { Text(stringResource(Res.string.shared_password)) },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (error != null) ErrorLine(error)
            }
        },
        confirmButton = {
            Button(onClick = { onConfirm(password) }, enabled = !busy && password.isNotEmpty()) {
                Text(confirmLabel)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text(stringResource(Res.string.shared_cancel)) } },
    )
}
