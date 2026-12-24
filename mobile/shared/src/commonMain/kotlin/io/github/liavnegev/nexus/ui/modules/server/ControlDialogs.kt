package io.github.liavnegev.nexus.ui.modules.server

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.api.models.ContainerUpdatePlan
import io.github.liavnegev.nexus.api.models.ServerComponentId
import io.github.liavnegev.nexus.api.models.UpdateWarning
import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.data.repo.PowerAction
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.modules.shared.ErrorLine
import io.github.liavnegev.nexus.ui.modules.shared.PasswordDialog
import kotlinx.coroutines.CancellationException
import org.jetbrains.compose.resources.stringResource

/** The confirmation before anything runs on the server. */
@Composable
internal fun ControlDialogs(control: ServerControl, dialog: ControlDialog, onClose: () -> Unit) {
    when (dialog) {
        is ControlDialog.Container -> ContainerPlanDialog(control, dialog.name, onClose)
        is ControlDialog.All -> StartDialog(
            control, stringResource(Res.string.server_all_title, dialog.containers.size), stringResource(Res.string.server_upd_all), onClose,
            onConfirm = { control.start(onStarted = onClose) { updateAll() } },
        ) {
            MutedText(stringResource(Res.string.server_all_body))
            dialog.containers.forEach { c ->
                Column {
                    Text(isolateLtr(c.name), style = MaterialTheme.typography.bodyMedium, color = nexusPalette().text)
                    VersionLine(c.currentVersion, c.newVersion)
                }
            }
        }
        is ControlDialog.Component -> StartDialog(
            control, stringResource(Res.string.server_plan_title, isolateLtr(componentName(dialog.id))), stringResource(Res.string.server_upd_one), onClose,
            onConfirm = { control.start(onStarted = onClose) { updateComponent(dialog.id) } },
        ) {
            MutedText(
                stringResource(
                    when (dialog.id) {
                        ServerComponentId.NEXUS -> Res.string.server_component_nexus_body
                        ServerComponentId.CLOUDFLARED -> Res.string.server_component_cloudflared_body
                        ServerComponentId.DOCKER -> Res.string.server_component_docker_body
                    },
                ),
            )
        }
        ControlDialog.Debian -> StartDialog(
            control, stringResource(Res.string.server_debian_title), stringResource(Res.string.server_upd_install), onClose,
            onConfirm = { control.start(onStarted = onClose) { installDebian() } },
        ) {
            MutedText(stringResource(Res.string.server_debian_body))
            if (control.data?.debian?.restartsDocker == true) MutedText(stringResource(Res.string.server_upd_restarts_docker))
        }
        is ControlDialog.Power -> {
            val off = dialog.action == PowerAction.Shutdown
            // The password lives only in the dialog's own memory and goes with it.
            PasswordDialog(
                title = stringResource(if (off) Res.string.server_power_shutdown_title else Res.string.server_power_reboot_title),
                body = stringResource(if (off) Res.string.server_power_shutdown_body else Res.string.server_power_reboot_body),
                confirmLabel = stringResource(if (off) Res.string.server_power_shutdown else Res.string.server_power_reboot),
                error = control.error?.let { stringResource(it) },
                busy = control.sending,
                danger = true,
                onConfirm = { password -> control.start(onStarted = onClose) { power(dialog.action, password) } },
                onDismiss = onClose,
            )
        }
    }
}

@Composable
private fun StartDialog(
    control: ServerControl,
    title: String,
    confirmLabel: String,
    onClose: () -> Unit,
    onConfirm: () -> Unit,
    ready: Boolean = true,
    content: @Composable () -> Unit,
) {
    AlertDialog(
        onDismissRequest = { if (!control.sending) onClose() },
        containerColor = nexusPalette().surface,
        shape = RoundedCornerShape(NexusRadius.xl),
        title = { Text(title, style = NexusType.cardTitle(title), color = nexusPalette().text) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                content()
                control.error?.let { ErrorLine(stringResource(it)) }
            }
        },
        confirmButton = { NxButton(confirmLabel, onConfirm, enabled = ready && !control.sending) },
        dismissButton = { NxButton(stringResource(Res.string.shared_cancel), onClose, variant = NxButtonVariant.Ghost, enabled = !control.sending) },
    )
}

/** One container: what is backed up, what is not and why, and a tick for every warning. */
@Composable
private fun ContainerPlanDialog(control: ServerControl, name: String, onClose: () -> Unit) {
    var plan by remember(name) { mutableStateOf<ContainerUpdatePlan?>(null) }
    var failed by remember(name) { mutableStateOf(false) }
    // Warnings the server added when it refused the first try.
    var extra by remember(name) { mutableStateOf<List<UpdateWarning>>(emptyList()) }
    var accepted by remember(name) { mutableStateOf<Set<UpdateWarning>>(emptySet()) }
    var reload by remember(name) { mutableIntStateOf(0) }
    LaunchedEffect(name, reload) {
        failed = false
        try { plan = control.api.plan(name) } catch (e: CancellationException) { throw e } catch (e: Exception) { failed = plan == null }
    }
    val loaded = plan
    val warnings = (loaded?.container?.warnings.orEmpty() + extra).distinct()
    val blocked = loaded?.container?.blocked
    StartDialog(
        control, stringResource(Res.string.server_plan_title, isolateLtr(name)), stringResource(Res.string.server_upd_one), onClose,
        ready = loaded != null && blocked == null && accepted.containsAll(warnings),
        onConfirm = {
            control.start(onStarted = onClose, onWarnings = { extra = it; reload++ }) { updateContainer(name, warnings.filter { it in accepted }) }
        },
    ) {
        when {
            failed -> {
                ErrorLine(stringResource(Res.string.server_plan_failed))
                NxButton(stringResource(Res.string.server_job_retry), { reload++ }, variant = NxButtonVariant.Outline)
            }
            loaded == null -> MutedText(stringResource(Res.string.server_plan_loading))
            blocked != null -> MutedText(stringResource(blockText(blocked)))
            else -> {
                PlanDetails(loaded)
                warnings.forEach { w ->
                    val on = w in accepted
                    Row(
                        Modifier.fillMaxWidth().toggleable(on, role = Role.Checkbox) { accepted = if (it) accepted + w else accepted - w },
                        horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(on, onCheckedChange = null, modifier = Modifier.padding(vertical = NexusSpace.sm))
                        Text(stringResource(warningText(w)), style = MaterialTheme.typography.bodyMedium, color = nexusPalette().text)
                    }
                }
            }
        }
    }
}

@Composable
private fun PlanDetails(plan: ContainerUpdatePlan) {
    val p = nexusPalette()
    VersionLine(plan.container.currentVersion, plan.container.newVersion)
    MutedText(stringResource(Res.string.server_plan_body))
    if (plan.mounts.isEmpty()) MutedText(stringResource(Res.string.server_plan_no_data))
    plan.mounts.sortedByDescending { it.backedUp }.forEach { m ->
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(isolateLtr(m.destination), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = p.text)
            val size = m.bytes?.let { " · " + ltrBytes(it.toDouble()) }.orEmpty()
            val why = m.reason?.let { ": " + stringResource(mountText(it)) }.orEmpty()
            Text(
                stringResource(if (m.backedUp) Res.string.server_plan_backed_up else Res.string.server_plan_not_backed_up) + (if (m.backedUp) "" else why) + size,
                style = MaterialTheme.typography.bodySmall, color = if (m.backedUp) p.success else p.muted,
            )
        }
    }
    if (plan.databaseDump) MutedText(stringResource(Res.string.server_plan_dump))
    MutedText(stringResource(Res.string.server_plan_size, ltrBytes(plan.backupBytes.toDouble()), ltrBytes(plan.freeBytes.toDouble())))
    if (!plan.healthCheck) MutedText(stringResource(Res.string.server_plan_no_health))
}
