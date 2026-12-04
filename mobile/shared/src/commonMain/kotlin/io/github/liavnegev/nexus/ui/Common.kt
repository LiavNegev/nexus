package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.BorderStroke
import io.github.liavnegev.nexus.theme.NexusRadius
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.offline_banner
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import androidx.compose.runtime.staticCompositionLocalOf
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.DisplayPrefs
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

/** Display choices and UI language for everything below the app root (set in NexusApp). */
val LocalDisplayPrefs = staticCompositionLocalOf { DisplayPrefs() }
val LocalUiLanguage = staticCompositionLocalOf { "en" }

@Composable
fun formatTimestamp(epochMs: Long): String = formatInstant(Instant.fromEpochMilliseconds(epochMs))

/** Date and time in the person's chosen formats (Settings > Display). */
@Composable
fun formatInstant(i: Instant): String = DisplayFormat.dateTime(i, LocalDisplayPrefs.current)

@Composable
fun formatTimeOnly(i: Instant): String = DisplayFormat.clock(i, LocalDisplayPrefs.current)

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
        // The web panel's card: 20dp corners and a border at 70%.
        shape = RoundedCornerShape(NexusRadius.xl),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f)),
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
        Text(value, style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers))
    }
}

enum class LedTone { Ok, Live, Warning, Danger, Off }

/**
 * An 8dp status "LED" (the web panel's Led): filled for running/OK, live, warning and danger, a
 * hollow ring for stopped. Always shown next to a text label, never alone.
 */
@Composable
fun Led(tone: LedTone, modifier: Modifier = Modifier) {
    val palette = nexusPalette()
    val shape = CircleShape
    val base = modifier.size(8.dp).clip(shape)
    when (tone) {
        LedTone.Off -> Box(base.border(1.5.dp, palette.muted, shape))
        else -> Box(base.background(when (tone) {
            LedTone.Ok -> palette.success
            LedTone.Live -> palette.accent
            LedTone.Warning -> palette.warning
            else -> palette.danger
        }))
    }
}

/** The wordmark, used once (on the first screen): NEX in the text colour, US in orange. */
@Composable
fun Wordmark(modifier: Modifier = Modifier) {
    val accent = MaterialTheme.colorScheme.primary
    Text(
        buildAnnotatedString {
            append("NEX")
            withStyle(SpanStyle(color = accent)) { append("US") }
        },
        style = MaterialTheme.typography.titleLarge.merge(NexusNumbers).copy(letterSpacing = 4.sp),
        modifier = modifier,
    )
}
