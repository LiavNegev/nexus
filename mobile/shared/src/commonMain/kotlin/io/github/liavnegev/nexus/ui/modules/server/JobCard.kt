package io.github.liavnegev.nexus.ui.modules.server

import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.liavnegev.nexus.api.models.ServerJob
import io.github.liavnegev.nexus.api.models.ServerJobItemsInner
import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.data.repo.ServerJobTracker
import io.github.liavnegev.nexus.data.repo.isFinished
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import org.jetbrains.compose.resources.stringResource

/** The running or last job: step, progress, one line per container, the log as it grows, and the result. */
@Composable
internal fun JobCard(tracker: ServerJobTracker) {
    if (tracker.jobId == null) return
    val p = nexusPalette()
    val job = tracker.job
    val finished = job?.isFinished() == true
    val shutdown = job?.kind == ServerJob.Kind.SHUTDOWN
    NxCard {
        Row(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
            Text(jobTitle(job), style = MaterialTheme.typography.titleMedium, color = p.text, modifier = Modifier.weight(1f))
            val status = if (tracker.reconnecting && !shutdown) stringResource(Res.string.server_job_reconnecting) else job?.let { stringResource(statusText(it.status)) }
            if (status != null) Text(status, style = MaterialTheme.typography.labelLarge, color = if (tracker.reconnecting) p.warning else job?.let { jobColor(it.status) } ?: p.muted)
        }
        if (!finished && !tracker.gaveUp) {
            val pct = job?.progressPct
            val track = Modifier.fillMaxWidth()
            if (pct == null || tracker.reconnecting) LinearProgressIndicator(track, color = p.accent, trackColor = p.border)
            else LinearProgressIndicator({ pct / 100f }, track, color = p.accent, trackColor = p.border)
            val step = job?.step
            if (step != null && !tracker.reconnecting) Text(
                stringResource(stepText(step)) + (if (pct != null) " · " + isolateLtr("$pct%") else ""),
                style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers), color = p.text,
            )
        }
        if (tracker.reconnecting) MutedText(
            stringResource(
                when (job?.kind) {
                    ServerJob.Kind.SHUTDOWN -> Res.string.server_job_shutdown_away
                    ServerJob.Kind.REBOOT -> Res.string.server_job_reboot_away
                    else -> Res.string.server_job_reconnecting_body
                },
            ),
        )
        if (tracker.gaveUp) MutedText(stringResource(if (shutdown) Res.string.server_job_shutdown_away else Res.string.server_job_gave_up))
        if (job?.status == ServerJob.Status.INTERRUPTED) MutedText(stringResource(Res.string.server_job_interrupted_body))
        job?.error?.let { JobError(it) }

        job?.items.orEmpty().forEach { item ->
            Column {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    Text(isolateLtr(item.name), style = MaterialTheme.typography.bodyMedium, color = p.text, modifier = Modifier.weight(1f))
                    Text(stringResource(itemStatusText(item.status)), style = MaterialTheme.typography.bodySmall, color = itemColor(item.status))
                }
                item.error?.let { JobError(it) }
            }
        }
        if (tracker.log.isNotEmpty()) JobLog(tracker.log)

        // A server that is off will not report back, so that card can be closed as well.
        val closable = finished || tracker.gaveUp || (shutdown && tracker.reconnecting)
        if (closable) Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            if (tracker.gaveUp) NxButton(stringResource(Res.string.server_job_retry), { tracker.retry() }, icon = Lucide.RotateCw, needsServer = false)
            NxButton(stringResource(Res.string.server_job_close), { tracker.dismiss() }, variant = NxButtonVariant.Outline, needsServer = false)
        }
    }
}

@Composable
private fun JobError(code: String) {
    val known = jobErrorText(code)
    Text(
        if (known != null) stringResource(known) else stringResource(Res.string.server_action_failed) + " " + isolateLtr(code),
        style = MaterialTheme.typography.bodyMedium, color = nexusPalette().danger,
    )
}

@Composable
private fun jobColor(s: ServerJob.Status): Color = nexusPalette().let {
    when (s) {
        ServerJob.Status.SUCCEEDED -> it.success
        ServerJob.Status.FAILED -> it.danger
        ServerJob.Status.ROLLED_BACK, ServerJob.Status.INTERRUPTED -> it.warning
        else -> it.muted
    }
}

@Composable
private fun itemColor(s: ServerJobItemsInner.Status): Color = nexusPalette().let {
    when (s) {
        ServerJobItemsInner.Status.SUCCEEDED -> it.success
        ServerJobItemsInner.Status.FAILED -> it.danger
        ServerJobItemsInner.Status.ROLLED_BACK -> it.warning
        else -> it.muted
    }
}

@Composable
private fun JobLog(log: String) {
    val lines = remember(log) { log.trimEnd().split('\n') }
    val state = rememberLazyListState()
    FollowEnd(state, lines, lines.lastIndex)
    MutedText(stringResource(Res.string.server_job_log))
    // Log text is code: left to right in every language.
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        LazyColumn(Modifier.fillMaxWidth().heightIn(max = 220.dp), state = state) {
            itemsIndexed(lines) { _, l ->
                Text(l.trimEnd('\r'), fontFamily = FontFamily.Monospace, fontSize = 11.sp, lineHeight = 15.sp, color = nexusPalette().text)
            }
        }
    }
}

/** Keeps a log at its end whenever [lines] change, unless the person scrolled up to read. */
@Composable
internal fun FollowEnd(state: LazyListState, lines: Any?, lastIndex: Int) {
    var pinned by remember { mutableStateOf(true) }
    // Only a finger lets go of the end: new lines also make the list "not at its end" for a moment.
    LaunchedEffect(state) { state.interactionSource.interactions.collect { if (it is DragInteraction.Start) pinned = false } }
    LaunchedEffect(state) { snapshotFlow { state.isScrollInProgress }.collect { if (!it && !state.canScrollForward) pinned = true } }
    LaunchedEffect(lines) { if (pinned && lastIndex >= 0) state.scrollToItem(lastIndex) }
}
