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
 * Page skeletons, the same rules as the web (apps/web/src/components/page-loading.tsx):
 *   - 0-200 ms: nothing, so a page that loads fast (or from the cache) never flashes a skeleton;
 *   - 200 ms-10 s: grey shapes in the layout of the real page, breathing softly (fade to 45% and
 *     back, the web's rhythm);
 *   - after 10 s: "taking too long" with a retry that reloads the page.
 * The skeleton disappears the moment the screen has data, because screens only show it while
 * their data is null. Compose follows the phone's "Remove animations" setting (animator duration
 * scale 0), which stops the breathing; the timers are plain delays, so they still run.
 */

/** Delay before a skeleton appears, and how long a load may take before we offer a retry. */
const val SKELETON_DELAY_MS = 200L
const val LOAD_TIMEOUT_MS = 10_000L

/**
 * Reloads the current page from scratch (ModuleHost provides it by re-keying the screen, which
 * cancels its stuck requests and starts fresh ones). Outside a module page it does nothing.
 */
val LocalPageReload = compositionLocalOf<() -> Unit> { {} }

/** The page layouts a skeleton can take. */
enum class SkeletonKind {
    /** Rows in one card: shopping items, tasks, users, notifications, containers. */
    List,

    /** Stacked cards with a few lines: settings-like pages, shared area, apps. */
    Cards,

    /** KPI tiles two per row, a chart, then rows: server, finance. */
    Dashboard,

    /** A month grid: calendar. */
    Calendar,

    /** Device tiles two per row: smart home. */
    Tiles,

    /** One status card with an image and a progress bar: printer. */
    Status,

    /** Home: the main brief cards, then KPI cards two per row. */
    Home,
}

/**
 * Shows a skeleton for [kind] while a page loads. Put it where the content will be and only while
 * the data is null; [onRetry] defaults to reloading the page.
 */
@Composable
fun LoadingSkeleton(kind: SkeletonKind, modifier: Modifier = Modifier, onRetry: (() -> Unit)? = null) {
    var phase by remember { mutableStateOf(0) } // 0 = waiting, 1 = skeleton, 2 = too slow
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
            Box(modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = label; liveRegion = LiveRegionMode.Polite }) {
                SkeletonBody(kind)
            }
        }
        else -> SlowLoad(onRetry ?: reload, modifier)
    }
}

/**
 * True once [SKELETON_DELAY_MS] has passed, for small in-card skeletons (the home brief cards) that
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
            NxButton(stringResource(Res.string.retry), onRetry, variant = NxButtonVariant.Outline, icon = Lucide.RotateCw)
        }
    }
}

/** The breathing alpha every bone shares (one transition per skeleton, so they pulse together). */
@Composable
fun breathe(): Float {
    val t = rememberInfiniteTransition(label = "skeleton")
    val a by t.animateFloat(1f, 0.45f, infiniteRepeatable(tween(800, easing = LinearEasing), RepeatMode.Reverse), label = "breathe")
    return a
}

/** One grey placeholder shape. */
@Composable
fun Bone(modifier: Modifier = Modifier, alpha: Float = 1f, radius: Dp = NexusRadius.md) {
    Box(modifier.graphicsLayer { this.alpha = alpha }.clip(RoundedCornerShape(radius)).background(nexusPalette().surface2))
}

@Composable
private fun SkeletonCard(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val p = nexusPalette()
    Column(
        modifier.clip(RoundedCornerShape(NexusRadius.xl)).background(p.surface)
            .border(1.dp, p.border.copy(alpha = 0.7f), RoundedCornerShape(NexusRadius.xl)).padding(NexusSpace.lg),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) { content() }
}

@Composable
private fun SkeletonBody(kind: SkeletonKind) {
    val a = breathe()
    val widths = listOf(0.66f, 0.5f, 0.75f, 0.4f, 0.6f)
    @Composable
    fun lines(n: Int) {
        Bone(Modifier.fillMaxWidth(0.33f).height(18.dp), a)
        repeat(n) { Bone(Modifier.fillMaxWidth(listOf(1f, 0.83f, 0.66f)[it % 3]).height(12.dp), a) }
    }
    @Composable
    fun kpiRow() {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            repeat(2) {
                SkeletonCard(Modifier.weight(1f)) {
                    Bone(Modifier.fillMaxWidth(0.5f).height(10.dp), a)
                    Bone(Modifier.fillMaxWidth(0.7f).height(26.dp), a)
                }
            }
        }
    }
    @Composable
    fun rows(n: Int, leading: Dp = 20.dp) {
        SkeletonCard(Modifier.fillMaxWidth()) {
            repeat(n) { i ->
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Bone(Modifier.size(leading), a, radius = 6.dp)
                    Box(Modifier.weight(1f)) { Bone(Modifier.fillMaxWidth(widths[i % widths.size]).height(14.dp), a) }
                    Bone(Modifier.width(40.dp).height(14.dp), a)
                }
            }
        }
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        when (kind) {
            SkeletonKind.List -> rows(7)
            SkeletonKind.Cards -> repeat(3) { SkeletonCard(Modifier.fillMaxWidth()) { lines(2) } }
            SkeletonKind.Dashboard -> {
                kpiRow(); kpiRow()
                SkeletonCard(Modifier.fillMaxWidth()) { Bone(Modifier.fillMaxWidth(0.25f).height(16.dp), a); Bone(Modifier.fillMaxWidth().height(140.dp), a) }
                rows(4, leading = 10.dp)
            }
            SkeletonKind.Calendar -> SkeletonCard(Modifier.fillMaxWidth()) {
                repeat(5) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        repeat(7) { Bone(Modifier.weight(1f).aspectRatio(0.8f), a, radius = 6.dp) }
                    }
                }
            }
            SkeletonKind.Tiles -> repeat(3) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                    repeat(2) {
                        SkeletonCard(Modifier.weight(1f)) {
                            Bone(Modifier.size(36.dp), a, radius = 10.dp)
                            Bone(Modifier.fillMaxWidth(0.66f).height(14.dp), a)
                            Bone(Modifier.fillMaxWidth(0.33f).height(10.dp), a)
                        }
                    }
                }
            }
            SkeletonKind.Status -> {
                SkeletonCard(Modifier.fillMaxWidth()) {
                    Bone(Modifier.fillMaxWidth().aspectRatio(16f / 9f), a)
                    Bone(Modifier.fillMaxWidth(0.5f).height(16.dp), a)
                    Bone(Modifier.fillMaxWidth().height(8.dp), a, radius = 4.dp)
                }
                kpiRow()
            }
            SkeletonKind.Home -> {
                repeat(2) { SkeletonCard(Modifier.fillMaxWidth()) { lines(2) } }
                kpiRow(); kpiRow()
            }
        }
    }
}
