package io.github.liavnegev.nexus.ui.modules.notifications

import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalShell
import io.github.liavnegev.nexus.ui.icons.Lucide
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.api.models.Notification
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.Ago
import io.github.liavnegev.nexus.data.repo.NotificationsRepository
import io.github.liavnegev.nexus.data.repo.agoOf
import io.github.liavnegev.nexus.data.repo.paramCount
import io.github.liavnegev.nexus.data.repo.paramText
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.ui.Led
import io.github.liavnegev.nexus.ui.LedTone
import io.github.liavnegev.nexus.ui.RemoteState
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.modules.Destination
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import io.github.liavnegev.nexus.ui.modules.shared.ErrorLine
import io.github.liavnegev.nexus.ui.modules.shared.FailedBlock
import io.github.liavnegev.nexus.ui.modules.shared.MutedText
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Clock
import kotlin.time.Instant

/** Native Notifications page (ADR-025): list, mark one read, mark all read, open the linked page. */
@Composable
fun NotificationsScreen(ctx: ModuleContext) {
    val repo = ctx.repo ?: return
    val notes = remember(repo) { NotificationsRepository(repo) }
    val scope = rememberCoroutineScope()
    val list = remember(notes) { RemoteState(scope) { notes.list() } }
    LaunchedEffect(list) { while (true) { list.refresh(); delay(30_000) } }
    var failed by remember { mutableStateOf(false) }
    // Read in composition; called after a successful mark-read so the bell badge follows.
    val shell = LocalShell.current

    fun mark(block: suspend () -> Unit) {
        scope.launch {
            failed = false
            try { block(); list.refresh(); shell.refreshUnread() }
            catch (e: CancellationException) { throw e }
            catch (e: UnauthorizedException) { }
            catch (e: Exception) { failed = true }
        }
    }

    ModuleScaffold(
        ctx, onRefresh = { list.refresh() }, title = stringResource(Res.string.module_notifications), offlineSinceMs = list.offlineSinceMs,
        actions = {
            if (list.data?.notifications?.any { it.readAt == null } == true) {
                NxIconButton(Lucide.CheckCheck, stringResource(Res.string.notifications_mark_all_read), onClick = { mark { notes.markAllRead() } })
            }
        },
    ) {
        val data = list.data
        if (data == null) {
            if (list.failed) FailedBlock({ list.refresh() }) else LoadingSkeleton(SkeletonKind.List, Modifier.padding(NexusSpace.lg))
        } else PageColumn {
            if (failed) ErrorLine(stringResource(Res.string.action_failed))
            if (data.notifications.isEmpty()) NxCard { MutedText(stringResource(Res.string.notifications_empty)) }
            data.notifications.forEach { n ->
                val target = n.link?.let { Destination.fromHref(it) }
                NxCard(
                    Modifier.alpha(if (n.readAt != null) 0.6f else 1f),
                    onClick = target?.let { t -> { ctx.app.navigate(Screen.Module(t.first, t.second)) } },
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.Top) {
                        Led(when (n.severity) { Notification.Severity.CRITICAL -> LedTone.Danger; Notification.Severity.WARNING -> LedTone.Warning; else -> LedTone.Off }, Modifier.padding(top = 6.dp))
                        androidx.compose.foundation.layout.Column(Modifier.weight(1f)) {
                            Text(notificationText(n), style = MaterialTheme.typography.bodyLarge, color = nexusPalette().text)
                            MutedText(agoText(n.createdAt))
                        }
                        if (n.readAt == null) NxIconButton(Lucide.Check, stringResource(Res.string.notifications_mark_read), onClick = { mark { notes.markRead(n.id) } })
                    }
                }
            }
        }
    }
}


@Composable
private fun agoText(iso: String): String {
    val then = runCatching { Instant.parse(iso) }.getOrNull() ?: return ""
    val ago = agoOf(Clock.System.now().toEpochMilliseconds(), then.toEpochMilliseconds())
    return when (ago.unit) {
        Ago.Unit.Now -> stringResource(Res.string.notifications_ago_now)
        Ago.Unit.Minute -> if (ago.amount == 1) stringResource(Res.string.notifications_ago_minute) else stringResource(Res.string.notifications_ago_minutes, ago.amount)
        Ago.Unit.Hour -> if (ago.amount == 1) stringResource(Res.string.notifications_ago_hour) else stringResource(Res.string.notifications_ago_hours, ago.amount)
        Ago.Unit.Day -> if (ago.amount == 1) stringResource(Res.string.notifications_ago_day) else stringResource(Res.string.notifications_ago_days, ago.amount)
        Ago.Unit.Date -> formatInstant(then)
    }
}

/** The sentence of a notification; a kind this app does not know is shown as its raw key (as the web does). */
@Composable
private fun notificationText(n: Notification): String {
    val p = n.params
    val name = paramText(p, "name")
    val names = paramText(p, "names")
    val count = paramCount(p)
    return when (n.kind) {
        "system.welcome" -> stringResource(Res.string.notif_system_welcome)
        "server.containerExited" -> stringResource(Res.string.notif_server_container_exited, name, paramText(p, "code"))
        "server.containerOom" -> stringResource(Res.string.notif_server_container_oom, name)
        "server.containerRestartLoop" -> stringResource(Res.string.notif_server_container_restart_loop, name, count)
        "server.containerUnhealthy" -> stringResource(Res.string.notif_server_container_unhealthy, name)
        "server.diskNotMounted" -> stringResource(Res.string.notif_server_disk_not_mounted, paramText(p, "label"))
        "server.diskFull" -> stringResource(Res.string.notif_server_disk_full, paramText(p, "label"), paramText(p, "pct"))
        "server.imageUpdates" -> if (count == 1) stringResource(Res.string.notif_server_image_updates_one, names) else stringResource(Res.string.notif_server_image_updates_other, count, names)
        "shopping.itemsDue" -> if (count == 1) stringResource(Res.string.notif_shopping_items_due_one, names) else stringResource(Res.string.notif_shopping_items_due_other, count, names)
        "finance.syncFailed" -> stringResource(Res.string.notif_finance_sync_failed, name)
        "apps.installDone" -> stringResource(Res.string.notif_apps_install_done, name)
        "apps.updateDone" -> stringResource(Res.string.notif_apps_update_done, name)
        "apps.uninstallDone" -> stringResource(Res.string.notif_apps_uninstall_done, name)
        "apps.jobFailed" -> stringResource(
            when (paramText(p, "action")) {
                "install" -> Res.string.notif_apps_job_failed_install
                "update" -> Res.string.notif_apps_job_failed_update
                "uninstall" -> Res.string.notif_apps_job_failed_uninstall
                "start" -> Res.string.notif_apps_job_failed_start
                "stop" -> Res.string.notif_apps_job_failed_stop
                "restart" -> Res.string.notif_apps_job_failed_restart
                else -> Res.string.notif_apps_job_failed_other
            },
            name,
        )
        else -> n.kind
    }
}
