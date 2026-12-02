package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.offline_banner
import io.github.liavnegev.nexus.theme.NexusSpace
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.number
import kotlinx.datetime.toLocalDateTime
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Instant

/** A value that is loaded over the network, falls back to cache, and can be refreshed. */
class RemoteState<T>(private val scope: CoroutineScope, private val loader: suspend () -> Loaded<T>) {
    var data: T? by mutableStateOf(null)
        private set
    var offlineSinceMs: Long? by mutableStateOf(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set

    fun refresh() {
        if (loading) return
        scope.launch {
            loading = true
            try {
                val l = loader()
                data = l.value
                offlineSinceMs = l.offlineSinceMs
                failed = false
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
                // The controller already moved the user to sign-in.
            } catch (e: Exception) {
                failed = true
            } finally {
                loading = false
            }
        }
    }
}

fun formatTimestamp(epochMs: Long): String = formatInstant(Instant.fromEpochMilliseconds(epochMs))

fun formatInstant(i: Instant): String {
    val t = i.toLocalDateTime(TimeZone.currentSystemDefault())
    fun p(n: Int) = n.toString().padStart(2, '0')
    return "${p(t.day)}.${p(t.month.number)} ${p(t.hour)}:${p(t.minute)}"
}

fun formatTimeOnly(i: Instant): String {
    val t = i.toLocalDateTime(TimeZone.currentSystemDefault())
    return t.hour.toString().padStart(2, '0') + ":" + t.minute.toString().padStart(2, '0')
}

fun parseInstantOrNull(s: String?): Instant? = try { s?.let { Instant.parse(it) } } catch (_: Exception) { null }

@Composable
fun OfflineBanner(sinceMs: Long?) {
    if (sinceMs == null) return
    Surface(color = MaterialTheme.colorScheme.tertiaryContainer, modifier = Modifier.fillMaxWidth()) {
        Text(
            stringResource(Res.string.offline_banner, formatTimestamp(sinceMs)),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onTertiaryContainer,
            modifier = Modifier.padding(horizontal = NexusSpace.lg, vertical = NexusSpace.sm),
        )
    }
}

@Composable
fun NexusCard(modifier: Modifier = Modifier, title: String? = null, content: @Composable () -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.padding(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            if (title != null) Text(title, style = MaterialTheme.typography.titleMedium)
            content()
        }
    }
}

@Composable
fun LabelValueRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}
