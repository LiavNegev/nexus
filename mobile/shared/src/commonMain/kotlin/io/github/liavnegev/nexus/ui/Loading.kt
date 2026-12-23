package io.github.liavnegev.nexus.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.loading
import io.github.liavnegev.nexus.resources.loading_slow_body
import io.github.liavnegev.nexus.resources.loading_slow_title
import io.github.liavnegev.nexus.resources.retry
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import kotlinx.coroutines.delay
import org.jetbrains.compose.resources.stringResource

/*
 * What a page shows while it has no data yet, the same rules as the web
 * (apps/web/src/components/page-loading.tsx):
 *   - 0-200 ms: nothing, so a page that loads fast (or from memory) never flashes a loader;
 *   - 200 ms-10 s: the page loader, the Nexus N drawing and erasing in a loop (NexusMark.kt);
 *   - after 10 s: "taking too long" with a retry that reloads the page.
 * The loader disappears the moment the screen has data, because screens only show it while their
 * data is null. Compose follows the phone's "Remove animations" setting, which stills the mark;
 * the timers are plain delays, so they still run.
 */

/** Delay before the loader appears, and how long a load may take before we offer a retry. */
const val SKELETON_DELAY_MS = 200L
const val LOAD_TIMEOUT_MS = 10_000L

/**
 * Reloads the current page from scratch (ModuleHost provides it by re-keying the screen, which
 * cancels its stuck requests and starts fresh ones). Outside a module page it does nothing.
 */
val LocalPageReload = compositionLocalOf<() -> Unit> { {} }

/**
 * The kind of page that is loading. Kept so every screen still says what it is; all kinds show
 * the same page loader now (the grey per-page shapes are gone).
 */
enum class SkeletonKind { List, Cards, Dashboard, Calendar, Tiles, Status, Home }

/**
 * Shows the page loader while a page loads. Put it where the content will be and only while the
 * data is null; [onRetry] defaults to reloading the page.
 */
@Composable
fun LoadingSkeleton(@Suppress("UNUSED_PARAMETER") kind: SkeletonKind, modifier: Modifier = Modifier, onRetry: (() -> Unit)? = null) {
    var phase by remember { mutableStateOf(0) } // 0 = waiting, 1 = loader, 2 = too slow
    LaunchedEffect(Unit) {
        delay(SKELETON_DELAY_MS)
        phase = 1
        delay(LOAD_TIMEOUT_MS - SKELETON_DELAY_MS)
        phase = 2
    }
    val reload = LocalPageReload.current
    when (phase) {
        0 -> Spacer(modifier)
        1 -> {
            val label = stringResource(Res.string.loading)
            Box(
                modifier.fillMaxWidth().heightIn(min = 280.dp).clearAndSetSemantics { contentDescription = label; liveRegion = LiveRegionMode.Polite },
                contentAlignment = Alignment.Center,
            ) { PageLoaderMark() }
        }
        else -> SlowLoad(onRetry ?: reload, modifier)
    }
}

/**
 * True once [SKELETON_DELAY_MS] has passed, for small in-card loaders (the home brief cards) that
 * follow the same "nothing for the first 200 ms" rule without the page-level timeout.
 */
@Composable
fun afterSkeletonDelay(): Boolean {
    var shown by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(SKELETON_DELAY_MS); shown = true }
    return shown
}

/** "This is taking longer than usual" with a retry: the same card as FailedBlock, with a title. */
@Composable
fun SlowLoad(onRetry: () -> Unit, modifier: Modifier = Modifier) {
    val p = nexusPalette()
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(NexusRadius.lg)).background(p.dangerSoft)
            .border(1.dp, p.danger.copy(alpha = 0.4f), RoundedCornerShape(NexusRadius.lg)).padding(12.dp)
            // Announced when it appears; its text and Retry stay readable (no clearAndSet here).
            .semantics { liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Lucide.CircleAlert, null, tint = p.danger, modifier = Modifier.padding(top = 2.dp).size(16.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(Res.string.loading_slow_title), style = MaterialTheme.typography.titleSmall, color = p.text)
            Text(stringResource(Res.string.loading_slow_body), style = MaterialTheme.typography.bodyMedium, color = p.muted)
            NxButton(stringResource(Res.string.retry), onRetry, variant = NxButtonVariant.Outline, icon = Lucide.RotateCw, needsServer = false)
        }
    }
}
