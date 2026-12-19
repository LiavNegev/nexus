@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.m1

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.api.models.Instance
import kotlinx.coroutines.launch
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.m1_cancel
import io.github.liavnegev.nexus.resources.m1_link_google
import io.github.liavnegev.nexus.resources.m1_ok
import io.github.liavnegev.nexus.resources.m1_shared_edit
import io.github.liavnegev.nexus.resources.m1_shared_view
import io.github.liavnegev.nexus.resources.retry
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.NexusCard
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.atStartOfDayIn
import kotlinx.datetime.toLocalDateTime
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Instant

/** What the viewer may do in the opened instance (their own = owner). */
data class M1Access(val permission: Instance.Permission, val ownerName: String?) {
    val isOwner get() = permission == Instance.Permission.OWNER
    val canEdit get() = permission != Instance.Permission.VIEW
}

/** The viewer's access to the instance a page was opened with; owner until the instance list says otherwise. */
@Composable
fun rememberM1Access(ctx: ModuleContext): M1Access {
    var access by remember(ctx.instanceId) { mutableStateOf(M1Access(Instance.Permission.OWNER, null)) }
    LaunchedEffect(ctx.instanceId) {
        val id = ctx.instanceId ?: return@LaunchedEffect
        try {
            val all = ctx.repo?.instances()?.value ?: return@LaunchedEffect
            val found = (all.shared + all.own).firstOrNull { it.id == id }
            if (found != null) access = M1Access(found.permission, found.owner.name)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            // Keep the default; a write the server refuses shows its own error.
        }
    }
    return access
}

/** "Shared by X · view only" above a page that shows someone else's instance. */
@Composable
fun SharedBanner(access: M1Access) {
    val owner = access.ownerName ?: return
    if (access.isOwner) return
    Surface(color = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.fillMaxWidth()) {
        Text(
            stringResource(if (access.canEdit) Res.string.m1_shared_edit else Res.string.m1_shared_view, owner),
            style = MaterialTheme.typography.labelLarge,
            modifier = Modifier.padding(horizontal = NexusSpace.lg, vertical = NexusSpace.sm),
        )
    }
}

/** A red message with a way out: "Retry" asks again. */
@Composable
fun M1ErrorBanner(message: String, onRetry: (() -> Unit)? = null, modifier: Modifier = Modifier) {
    Surface(color = nexusPalette().dangerSoft, shape = MaterialTheme.shapes.medium, modifier = modifier.fillMaxWidth()) {
        Row(Modifier.padding(NexusSpace.md), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
            if (onRetry != null) TextButton(onClick = onRetry) { Text(stringResource(Res.string.retry)) }
        }
    }
}

/** The origin of the server (without `/api/v1`), for the one browser hop: linking a Google account. */
fun serverOrigin(ctx: ModuleContext): String = (ctx.repo?.base ?: "").removeSuffix("/api/v1").trimEnd('/')

@kotlinx.serialization.Serializable
internal data class GoogleHandoff(val url: String)

/**
 * The "Link Google account" action. The Custom Tab has no Nexus session, so the app first asks
 * for a one-time, 2-minute link (POST /calendar/oauth/mobile-start, with the bearer token) and
 * opens that; the server returns it on the host Google redirects to. [onError] gets the server's
 * error code (e.g. no_client) or null for a network failure.
 */
@Composable
fun rememberGoogleLinker(ctx: ModuleContext, onError: (String?) -> Unit = {}): () -> Unit {
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    return remember(ctx) {
        {
            scope.launch {
                val repo = ctx.repo ?: return@launch
                try {
                    val q = ctx.instanceId?.let { "?instance=$it" }.orEmpty()
                    val r = repo.call { io.github.liavnegev.nexus.data.repo.RawApi(repo).post<GoogleHandoff>("/calendar/oauth/mobile-start$q") }
                    ctx.app.openExternal(r.url)
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: io.github.liavnegev.nexus.data.ApiException) {
                    onError(e.code)
                } catch (e: Exception) {
                    onError(null)
                }
            }
            Unit
        }
    }
}

/**
 * Google is not linked (or lacks the Tasks permission): says so and, for the owner, offers the
 * one step that needs the browser, because Google forbids its consent screen inside an app.
 */
@Composable
fun GoogleLinkCard(ctx: ModuleContext, message: String, canLink: Boolean, extra: (@Composable () -> Unit)? = null) {
    NexusCard {
        Text(message, style = MaterialTheme.typography.bodyLarge)
        if (canLink) {
            Button(onClick = rememberGoogleLinker(ctx)) { Text(stringResource(Res.string.m1_link_google)) }
        }
        extra?.invoke()
    }
}

/** A yes/no question before something is deleted. */
@Composable
fun M1Confirm(title: String, text: String, confirm: String, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { Text(text) },
        confirmButton = { TextButton(onClick = onConfirm) { Text(confirm, color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(Res.string.m1_cancel)) } },
    )
}

/** A picker button: shows [selectedLabel] and opens a menu of [options] (id to label). */
@Composable
fun M1Dropdown(
    selectedLabel: String,
    options: List<Pair<String, String>>,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    var open by remember { mutableStateOf(false) }
    Column(modifier) {
        OutlinedButton(onClick = { open = true }, enabled = enabled, modifier = Modifier.fillMaxWidth()) {
            Text(selectedLabel, maxLines = 1, modifier = Modifier.weight(1f))
            Text("▾")
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            for ((id, label) in options) DropdownMenuItem(text = { Text(label) }, onClick = { open = false; onSelect(id) })
        }
    }
}

@Composable
fun M1DatePickerDialog(initial: LocalDate, onPick: (LocalDate) -> Unit, onDismiss: () -> Unit) {
    val state = rememberDatePickerState(initialSelectedDateMillis = initial.atStartOfDayIn(TimeZone.UTC).toEpochMilliseconds())
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = {
                state.selectedDateMillis?.let { onPick(Instant.fromEpochMilliseconds(it).toLocalDateTime(TimeZone.UTC).date) }
                onDismiss()
            }) { Text(stringResource(Res.string.m1_ok)) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(Res.string.m1_cancel)) } },
    ) { DatePicker(state) }
}

@Composable
fun M1TimePickerDialog(initial: LocalTime, is24Hour: Boolean, onPick: (LocalTime) -> Unit, onDismiss: () -> Unit) {
    val state = rememberTimePickerState(initial.hour, initial.minute, is24Hour)
    AlertDialog(
        onDismissRequest = onDismiss,
        text = { Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) { TimePicker(state) } },
        confirmButton = { TextButton(onClick = { onPick(LocalTime(state.hour, state.minute)); onDismiss() }) { Text(stringResource(Res.string.m1_ok)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(Res.string.m1_cancel)) } },
    )
}
