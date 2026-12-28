package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.api.models.Module
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.loading
import io.github.liavnegev.nexus.resources.loading_slow_body
import io.github.liavnegev.nexus.resources.loading_slow_title
import io.github.liavnegev.nexus.resources.retry
import io.github.liavnegev.nexus.resources.splash_wordmark
import io.github.liavnegev.nexus.theme.LocalNexusFonts
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.modules.Destination
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModulePage
import kotlinx.coroutines.delay
import org.jetbrains.compose.resources.stringResource

/*
 * The startup splash (app launch only), the web's launch splash in Compose: on Lab Black, the
 * mark's nodes appear, the lines draw the N, then NEXUS enters (about 2 s; NexusMark.kt). It
 * takes over seamlessly from the system splash, which shows the same black and no icon.
 *
 * It leaves when the animation has played (MIN_MS) and, when signed in, every screen has loaded
 * its data: the screens are composed hidden underneath (PreloadScreens), so their reads fill the
 * repository's memory and opening any of them afterwards is instant. It waits until no read is
 * in flight (a read that cannot reach the server falls back to the saved copy, so offline it
 * leaves as soon as the saved data is in). After 10 s it says it is taking longer than usual and
 * offers Retry; after CAP_MS it leaves anyway, so the app can never stay stuck behind it.
 */

private const val MIN_MS = 2_300L
private const val SLOW_MS = 10_000L
private const val CAP_MS = 30_000L
private const val SETTLE_MS = 300L
private const val FADE_MS = 260L

private fun signedIn(app: AppController) = app.token != null && app.screen.let { it == Screen.Home || it == Screen.Settings || it == Screen.BottomBarSettings || it == Screen.NotificationSettings || it is Screen.Module }

@Composable
fun LaunchSplash(app: AppController) {
    if (!app.launching) return
    var ms by remember { mutableLongStateOf(0L) }
    var leaving by remember { mutableStateOf(false) }
    var fade by remember { mutableStateOf(1f) }
    LaunchedEffect(Unit) {
        val first = withFrameMillis { it }
        while (true) withFrameMillis { ms = it - first }
    }
    LaunchedEffect(Unit) {
        var idleSince = -1L
        while (true) {
            delay(80)
            val repo = app.repository
            val idle = repo == null || (app.preloadReady && repo.inFlight == 0)
            idleSince = if (idle) (if (idleSince < 0) ms else idleSince) else -1L
            val dataIn = !signedIn(app) || (idleSince >= 0 && ms - idleSince >= SETTLE_MS)
            if ((ms >= MIN_MS && dataIn) || ms >= CAP_MS) break
        }
        leaving = true
        val from = ms
        while (ms - from < FADE_MS) { fade = 1f - (ms - from).toFloat() / FADE_MS; delay(16) }
        app.launching = false
    }
    val label = stringResource(Res.string.loading)
    Box(
        Modifier.fillMaxSize().graphicsLayer { alpha = if (leaving) fade else 1f }.background(NexusLabBlack)
            // Touches stop here while the app loads underneath.
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}
            .semantics { contentDescription = label; liveRegion = LiveRegionMode.Polite },
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.clearAndSetSemantics {}) { LaunchMark(ms, 112.dp, NexusSilver) }
            Spacer(Modifier.height(22.dp))
            val w = ((ms - LaunchTimeline.WORD_START).toFloat() / LaunchTimeline.WORD_MS).coerceIn(0f, 1f).let { WordEase.transform(it) }
            Text(
                stringResource(Res.string.splash_wordmark),
                color = NexusSilver,
                fontFamily = LocalNexusFonts.current.display,
                fontWeight = FontWeight.Bold,
                fontSize = 28.sp,
                letterSpacing = (0.55f - 0.35f * w).em,
                modifier = Modifier.graphicsLayer { alpha = w; translationY = (1f - w) * 10.dp.toPx() }.clearAndSetSemantics {},
            )
            if (ms >= SLOW_MS && !leaving) {
                Spacer(Modifier.height(36.dp))
                Column(
                    Modifier.widthIn(max = 320.dp).padding(horizontal = 24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(stringResource(Res.string.loading_slow_title), color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                    Text(stringResource(Res.string.loading_slow_body), color = NexusSilver, fontSize = 14.sp, textAlign = TextAlign.Center)
                    NxButton(stringResource(Res.string.retry), { app.retryLaunch() }, variant = NxButtonVariant.Primary, icon = Lucide.RotateCw, needsServer = false)
                }
            }
        }
    }
}

/**
 * Every screen the user can open, composed hidden under the splash so each one loads its own
 * data the way it normally does (nothing to keep in step per module). Removed when the splash
 * leaves; what they read stays in the repository's memory.
 */
@Composable
fun PreloadScreens(app: AppController) {
    val repo = app.repository ?: return
    var targets by remember { mutableStateOf<List<Destination>?>(null) }
    val generation = app.launchGeneration
    LaunchedEffect(repo, generation) {
        val me = try { repo.me().value } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { null }
        me?.let { app.applyMe(it) }
        val active = try { repo.modules().value.modules.filter { it.status == Module.Status.ACTIVE }.map { it.id } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { null }
        val modulePages = Destination.entries.filter { d ->
            val id = d.moduleId
            id != null && (active == null || id in active) && (!d.adminOnly || app.isAdmin)
        }
        val all = modulePages + listOfNotNull(Destination.ADMIN.takeIf { app.isAdmin }, Destination.NOTIFICATIONS, Destination.SHARED, Destination.ACCOUNT)
        targets = all
        val instances = try { repo.instances().value.let { l -> (l.own + l.shared).map { it.id }.toSet() } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { null }
        app.checkRestored(all.takeIf { me != null && active != null }, instances)
        app.preloadReady = true
    }
    Box(Modifier.fillMaxSize().graphicsLayer { alpha = 0f }.clearAndSetSemantics {}) {
        key(generation) {
            targets?.forEach { d -> key(d) { Box(Modifier.fillMaxSize()) { ModulePage(d, ModuleContext(app, null)) } } }
        }
    }
}
