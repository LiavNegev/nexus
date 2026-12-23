package io.github.liavnegev.nexus.ui.modules.printer

import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.api.models.DiscoverPrinters200ResponsePrintersInner
import io.github.liavnegev.nexus.api.models.PrinterStatus
import io.github.liavnegev.nexus.api.models.RunPrinterActionRequest
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.HaProblem
import io.github.liavnegev.nexus.data.repo.PrinterRepository
import io.github.liavnegev.nexus.data.repo.fmt1
import io.github.liavnegev.nexus.data.repo.problemOf
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.Led
import io.github.liavnegev.nexus.ui.LedTone
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.formatTimestamp
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.decodeToImageBitmap
import org.jetbrains.compose.resources.stringResource

private const val POLL_MS = 10_000L

/** Native 3D printer page (ADR-025): status, capability-gated controls, camera, setup. */
@Composable
fun PrinterScreen(ctx: ModuleContext) {
    val printer = remember(ctx.instanceId) { PrinterRepository(ctx.repo!!, ctx.instanceId) }
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf<PrinterStatus?>(null) }
    var problem by remember { mutableStateOf<HaProblem?>(null) }
    var offlineSince by remember { mutableStateOf<Long?>(null) }
    var loading by remember { mutableStateOf(true) }
    var reload by remember { mutableStateOf(0) }

    // Load now, then poll while the screen is on.
    LaunchedEffect(printer, reload) {
        var first = true
        while (true) {
            try {
                val s = printer.status()
                status = s.value; offlineSince = s.offlineSinceMs; problem = null
            } catch (e: CancellationException) { throw e }
            catch (e: UnauthorizedException) { return@LaunchedEffect }
            catch (e: Exception) { problem = problemOf(e) }
            loading = false
            // Not set up: nothing live to poll (the setup card reloads on save).
            if (status?.configured == false && first) return@LaunchedEffect
            first = false
            delay(POLL_MS)
        }
    }

    ModuleScaffold(ctx, onRefresh = { reload++ }, title = stringResource(Res.string.module_printer), offlineSinceMs = offlineSince) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding16(), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            val s = status
            when {
                loading -> LoadingSkeleton(SkeletonKind.Status)
                s == null -> ProblemCard(problem ?: HaProblem.Failed) { loading = true; reload++ }
                !s.configured -> if (ctx.instanceId == null) Setup(printer) { status = it; problem = null; reload++ }
                    else NxCard { Text(stringResource(Res.string.printer_not_set_up_viewer), fontWeight = FontWeight.SemiBold) }
                else -> {
                    problem?.let { ProblemCard(it, null) }
                    StatusCard(s, printer, scope) { status = it }
                }
            }
        }
    }
}

private fun Modifier.padding16(): Modifier = this.then(Modifier.padding(NexusSpace.lg))

@Composable
private fun ProblemCard(p: HaProblem, onRetry: (() -> Unit)?) {
    val (t, hint) = when (p) {
        HaProblem.Unreachable -> stringResource(Res.string.printer_unreachable) to stringResource(Res.string.printer_unreachable_hint)
        HaProblem.Unauthorized -> stringResource(Res.string.printer_unauthorized) to stringResource(Res.string.printer_unauthorized_hint)
        HaProblem.Failed -> stringResource(Res.string.printer_failed) to null
    }
    NxCard(spacing = 8.dp) {
        Text(t, fontWeight = FontWeight.SemiBold)
        hint?.let { MutedText(it) }
        onRetry?.let { NxButton(stringResource(Res.string.printer_retry), it, variant = NxButtonVariant.Outline, icon = Lucide.RotateCw) }
    }
}

@Composable
private fun Setup(printer: PrinterRepository, onSaved: (PrinterStatus) -> Unit) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var found by remember { mutableStateOf<List<DiscoverPrinters200ResponsePrintersInner>?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    NxCard {
        PrinterCardTitle(stringResource(Res.string.printer_setup_title))
        MutedText(stringResource(Res.string.printer_setup_intro))
        Text(stringResource(Res.string.printer_setup_guide_title), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
        listOf(Res.string.printer_setup_guide_1, Res.string.printer_setup_guide_2, Res.string.printer_setup_guide_3).forEachIndexed { i, r ->
            Text("${i + 1}. " + stringResource(r), style = MaterialTheme.typography.bodyMedium, color = nexusPalette().muted)
        }
        message?.let {
            Text(
                when (it) {
                    "none" -> stringResource(Res.string.printer_setup_none)
                    "notConnected" -> stringResource(Res.string.printer_setup_not_connected)
                    else -> stringResource(Res.string.printer_setup_save_failed)
                },
                color = nexusPalette().danger, style = MaterialTheme.typography.bodyMedium,
            )
        }
        found?.takeIf { it.isNotEmpty() }?.let { list ->
            Text(stringResource(Res.string.printer_setup_pick), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            list.forEach { p ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(p.name, style = MaterialTheme.typography.bodyLarge)
                        Text(p.entityPrefix, style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted)
                    }
                    NxButton(stringResource(if (busy) Res.string.printer_setup_saving else Res.string.printer_setup_use), enabled = !busy, onClick = {
                        busy = true
                        scope.launch {
                            try { onSaved(printer.saveSettings(p.entityPrefix)); message = null }
                            catch (e: CancellationException) { throw e }
                            catch (e: ApiException) { message = if (e.code == "ha_not_connected") "notConnected" else "saveFailed" }
                            catch (e: Exception) { message = "saveFailed" }
                            busy = false
                        }
                    })
                }
            }
        }
        val find: () -> Unit = {
            busy = true; message = null
            scope.launch {
                try { found = printer.discover().also { if (it.isEmpty()) message = "none" } }
                catch (e: CancellationException) { throw e }
                catch (e: ApiException) { message = if (e.code == "ha_unreachable" || e.code == "ha_not_connected") "notConnected" else "saveFailed" }
                catch (e: Exception) { message = "saveFailed" }
                busy = false
            }
        }
        if (found != null) NxButton(stringResource(Res.string.printer_setup_find), find, variant = NxButtonVariant.Outline, enabled = !busy, icon = Lucide.Search)
        else NxButton(stringResource(if (busy) Res.string.printer_setup_finding else Res.string.printer_setup_find), find, enabled = !busy, icon = Lucide.Search)
    }
}

private fun ledOf(s: PrinterStatus.State) = when (s) {
    PrinterStatus.State.PRINTING -> LedTone.Live
    PrinterStatus.State.PREPARING, PrinterStatus.State.PAUSED -> LedTone.Warning
    PrinterStatus.State.FINISHED -> LedTone.Ok
    PrinterStatus.State.FAILED -> LedTone.Danger
    else -> LedTone.Off
}

@Composable
private fun stateLabel(s: PrinterStatus.State) = stringResource(when (s) {
    PrinterStatus.State.IDLE -> Res.string.printer_state_idle
    PrinterStatus.State.PREPARING -> Res.string.printer_state_preparing
    PrinterStatus.State.PRINTING -> Res.string.printer_state_printing
    PrinterStatus.State.PAUSED -> Res.string.printer_state_paused
    PrinterStatus.State.FINISHED -> Res.string.printer_state_finished
    PrinterStatus.State.FAILED -> Res.string.printer_state_failed
    PrinterStatus.State.OFFLINE -> Res.string.printer_state_offline
    PrinterStatus.State.UNKNOWN -> Res.string.printer_state_unknown
})

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StatusCard(s: PrinterStatus, printer: PrinterRepository, scope: kotlinx.coroutines.CoroutineScope, onStatus: (PrinterStatus) -> Unit) {
    var busy by remember { mutableStateOf(false) }
    var confirmStop by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun act(a: RunPrinterActionRequest.Action) {
        busy = true; error = null
        scope.launch {
            try { onStatus(printer.act(a)) }
            catch (e: CancellationException) { throw e }
            catch (e: ApiException) { error = if (e.code == "capability_unavailable") "unavailable" else "failed" }
            catch (e: UnauthorizedException) { }
            catch (e: Exception) { error = "failed" }
            busy = false
        }
    }

    val caps = s.capabilities
    val anyCap = caps.pause || caps.resume || caps.stop

    NxCard {
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
            Led(ledOf(s.state))
            Text(stateLabel(s.state), style = MaterialTheme.typography.titleSmall)
        }
        val jobTitle = s.jobName ?: stringResource(Res.string.printer_no_job)
        Text(jobTitle, style = NexusType.cardTitle(jobTitle))
        if (!s.online) MutedText(stringResource(Res.string.printer_offline_note))

        val pct = s.progress
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(stringResource(Res.string.printer_progress_label), color = nexusPalette().muted, style = MaterialTheme.typography.bodyMedium)
            Text(if (pct == null) "–" else "${kotlin.math.round(pct).toInt()}%", style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers))
        }
        LinearProgressIndicator(progress = { ((pct ?: 0.0) / 100.0).toFloat().coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth(), color = if (s.state == PrinterStatus.State.PRINTING) nexusPalette().accent else nexusPalette().muted, trackColor = nexusPalette().surface2, drawStopIndicator = {})

        val mins = s.remainingMinutes
        val timeLeft = when {
            mins == null -> "–"
            mins >= 60 -> stringResource(Res.string.printer_hours_minutes, mins / 60, mins % 60)
            else -> stringResource(Res.string.printer_minutes, mins)
        }
        Stat(stringResource(Res.string.printer_time_left), timeLeft)
        Stat(stringResource(Res.string.printer_layer_label), s.layer?.let { "${it.current ?: 0} / ${it.total ?: 0}" } ?: "–")
        Stat(stringResource(Res.string.printer_nozzle), isolateLtr("${fmt1(s.temperatures.nozzle?.current)}° / ${fmt1(s.temperatures.nozzle?.target)}°"))
        Stat(stringResource(Res.string.printer_bed), isolateLtr("${fmt1(s.temperatures.bed?.current)}° / ${fmt1(s.temperatures.bed?.target)}°"))

        if (s.ams.isNotEmpty()) {
            Text(stringResource(Res.string.printer_ams), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            val palette = nexusPalette()
            FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                s.ams.forEach { tray ->
                    Row(
                        Modifier.clip(androidx.compose.foundation.shape.RoundedCornerShape(12.dp)).border(1.dp, if (tray.active) palette.accent else palette.border, androidx.compose.foundation.shape.RoundedCornerShape(12.dp)).padding8(),
                        horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.size(24.dp).clip(CircleShape).background(parseHexColor(tray.color) ?: Color.Transparent).border(1.dp, palette.border, CircleShape))
                        Column {
                            Text(tray.material ?: stringResource(Res.string.printer_unknown_material), style = MaterialTheme.typography.labelLarge)
                            Text(
                                stringResource(Res.string.printer_slot, tray.slot) + (tray.remainingPct?.let { " · ${kotlin.math.round(it).toInt()}%" } ?: ""),
                                style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted,
                            )
                            if (tray.active) Text(stringResource(Res.string.printer_active), style = MaterialTheme.typography.labelSmall, color = palette.accentInk)
                        }
                    }
                }
            }
        }

        if (anyCap) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                if (caps.pause) NxButton(stringResource(Res.string.printer_pause), { act(RunPrinterActionRequest.Action.PAUSE) }, variant = NxButtonVariant.Outline, enabled = !busy, icon = Lucide.Pause)
                if (caps.resume) NxButton(stringResource(Res.string.printer_resume), { act(RunPrinterActionRequest.Action.RESUME) }, variant = NxButtonVariant.Outline, enabled = !busy, icon = Lucide.Play)
                if (caps.stop) NxButton(stringResource(Res.string.printer_stop), { confirmStop = true }, variant = NxButtonVariant.Outline, enabled = !busy, icon = Lucide.Square)
            }
        } else if (s.state != PrinterStatus.State.OFFLINE) {
            MutedText(stringResource(Res.string.printer_no_control))
        }
        error?.let { Text(stringResource(if (it == "unavailable") Res.string.printer_control_unavailable else Res.string.printer_control_failed), color = nexusPalette().danger, style = MaterialTheme.typography.bodyMedium) }
        s.updatedAt?.let { u -> io.github.liavnegev.nexus.ui.parseInstantOrNull(u)?.let { Text(stringResource(Res.string.printer_updated, io.github.liavnegev.nexus.ui.formatInstant(it)), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted) } }
    }

    if (s.camera) CameraCard(printer)

    if (confirmStop) AlertDialog(
        onDismissRequest = { confirmStop = false },
        title = { Text(stringResource(Res.string.printer_stop_title)) },
        text = { Text(stringResource(Res.string.printer_stop_confirm)) },
        confirmButton = { NxButton(stringResource(Res.string.printer_stop_yes), { confirmStop = false; act(RunPrinterActionRequest.Action.STOP) }, variant = NxButtonVariant.Danger) },
        dismissButton = { NxButton(stringResource(Res.string.printer_cancel), { confirmStop = false }, variant = NxButtonVariant.Ghost) },
    )
}

@Composable
private fun PrinterCardTitle(text: String) = Text(text, style = NexusType.cardTitle(text))

private fun Modifier.padding8(): Modifier = this.then(Modifier.padding(NexusSpace.sm))

@Composable
private fun Stat(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = nexusPalette().muted)
        Text(value, style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers))
    }
}

/** Snapshot refreshed every [POLL_MS] while composed. */
@Composable
private fun CameraCard(printer: PrinterRepository) {
    var image by remember { mutableStateOf<ImageBitmap?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(printer) {
        while (true) {
            try {
                image = printer.cameraSnapshot().decodeToImageBitmap()
                failed = false
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { failed = image == null }
            delay(POLL_MS)
        }
    }
    NxCard {
        PrinterCardTitle(stringResource(Res.string.printer_camera))
        val img = image
        if (img != null) Image(img, stringResource(Res.string.printer_camera_alt), Modifier.fillMaxWidth().aspectRatio(img.width.toFloat() / img.height.toFloat().coerceAtLeast(1f)).clip(androidx.compose.foundation.shape.RoundedCornerShape(12.dp)), contentScale = ContentScale.Fit)
        else if (failed) MutedText(stringResource(Res.string.printer_camera_unavailable))
    }
}

/** "#RRGGBB" or "#AARRGGBB"-less AMS filament colour; null when unusable. */
internal fun parseHexColor(hex: String?): Color? {
    val h = hex?.trim()?.removePrefix("#") ?: return null
    if (h.length != 6 && h.length != 8) return null
    val v = h.toLongOrNull(16) ?: return null
    return if (h.length == 6) Color(0xFF000000 or v) else Color(((v and 0xFF) shl 24) or (v ushr 8))
}
