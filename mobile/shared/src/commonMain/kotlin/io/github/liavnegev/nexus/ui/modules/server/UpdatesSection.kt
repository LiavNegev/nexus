package io.github.liavnegev.nexus.ui.modules.server

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.api.models.ContainerUpdate
import io.github.liavnegev.nexus.api.models.DebianPackage
import io.github.liavnegev.nexus.api.models.DebianUpdates
import io.github.liavnegev.nexus.api.models.ServerComponent
import io.github.liavnegev.nexus.api.models.ServerComponentId
import io.github.liavnegev.nexus.api.models.UpdateBlockReason
import io.github.liavnegev.nexus.api.models.UpdateStatus
import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.data.repo.PowerAction
import io.github.liavnegev.nexus.data.repo.updatableAtOnce
import io.github.liavnegev.nexus.data.repo.versionChange
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.BesideOrBelow
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxDivider
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.modules.shared.FailedBlock
import io.github.liavnegev.nexus.ui.parseInstantOrNull
import io.github.liavnegev.nexus.ui.rememberFlag
import org.jetbrains.compose.resources.stringResource

/** What the person is being asked about; null = no dialog. */
internal sealed interface ControlDialog {
    data class Container(val name: String) : ControlDialog
    data class All(val containers: List<ContainerUpdate>) : ControlDialog
    data class Component(val id: ServerComponentId) : ControlDialog
    data object Debian : ControlDialog
    data class Power(val action: PowerAction) : ControlDialog
}

/** Containers, core services and Debian packages that can be updated (ADR-028). */
@Composable
internal fun UpdatesSection(control: ServerControl, onOpenStore: () -> Unit) {
    var dialog by remember { mutableStateOf<ControlDialog?>(null) }
    val ask: (ControlDialog) -> Unit = { control.clearError(); dialog = it }
    val data = control.data
    SectionHeader(stringResource(Res.string.server_upd_title)) {
        if (data?.host?.dryRun == true) Badge(stringResource(Res.string.server_upd_simulation), nexusPalette().warning)
    }
    if (data == null) {
        if (control.updates.failed) FailedBlock({ control.refresh() })
        return
    }
    if (!data.host.available) Notice(stringResource(Res.string.server_upd_no_host))
    else if (data.host.dryRun) Notice(stringResource(Res.string.server_upd_simulation_body))
    // Errors of a dialog show in the dialog.
    if (dialog == null) control.error?.let { Notice(stringResource(it)) }

    val checked = parseInstantOrNull(data.checkedAt)
    BesideOrBelow({
        NxButton(stringResource(Res.string.server_upd_check), { control.start { check() } }, variant = NxButtonVariant.Outline, icon = Lucide.RefreshCw, enabled = control.canStart)
    }) { m -> MutedText(if (checked != null) stringResource(Res.string.server_upd_checked, formatInstant(checked)) else stringResource(Res.string.server_upd_never), m) }

    ContainersCard(data.containers, control.canStart, ask, onOpenStore)
    if (data.components.isNotEmpty()) NxCard {
        ServerCardTitle(stringResource(Res.string.server_upd_components))
        data.components.forEachIndexed { i, c ->
            if (i > 0) NxDivider()
            ComponentRow(c, control.canStart) { ask(ControlDialog.Component(c.id)) }
        }
    }
    data.debian?.let { DebianCard(it, control.canStart) { ask(ControlDialog.Debian) } }
    dialog?.let { ControlDialogs(control, it) { dialog = null; control.clearError() } }
}

@Composable
private fun ContainersCard(containers: List<ContainerUpdate>, canStart: Boolean, ask: (ControlDialog) -> Unit, onOpenStore: () -> Unit) {
    // Nexus' own containers are the "Nexus" line under core services.
    val available = containers.filter { it.status == UpdateStatus.AVAILABLE && it.blocked != UpdateBlockReason.OWN_STACK }
    val together = updatableAtOnce(containers)
    // Images built here and the like are never checked; that is not worth a line.
    val unknown = containers.filter { it.status == UpdateStatus.UNKNOWN && it.blocked == null }
    NxCard {
        ServerCardTitle(stringResource(Res.string.server_upd_containers))
        if (available.isEmpty()) MutedText(stringResource(Res.string.server_upd_containers_none))
        available.forEachIndexed { i, c ->
            if (i > 0) NxDivider()
            ContainerUpdateRow(c, canStart, showName = true, { ask(ControlDialog.Container(c.name)) }, onOpenStore)
        }
        if (unknown.isNotEmpty()) MutedText(stringResource(Res.string.server_upd_unknown, unknown.joinToString(", ") { isolateLtr(it.name) }))
        if (together.size > 1) NxButton(
            stringResource(Res.string.server_upd_all), { ask(ControlDialog.All(together)) },
            icon = Lucide.ArrowUpCircle, enabled = canStart, fullWidth = true,
        )
    }
}

/** One container's new version, with its Update button or the reason there is none. */
@Composable
internal fun ContainerUpdateRow(c: ContainerUpdate, canStart: Boolean, showName: Boolean, onUpdate: () -> Unit, onOpenStore: () -> Unit) {
    val blocked = c.blocked
    BesideOrBelow({
        if (blocked == null) NxButton(stringResource(Res.string.server_upd_one), onUpdate, variant = NxButtonVariant.Outline, enabled = canStart)
        else if (blocked == UpdateBlockReason.STORE_APP) NxButton(stringResource(Res.string.server_open_store), onOpenStore, variant = NxButtonVariant.Ghost, needsServer = false)
    }) { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (showName) Text(isolateLtr(c.name), style = MaterialTheme.typography.bodyLarge, color = nexusPalette().text)
            VersionLine(c.currentVersion, c.newVersion)
            if (blocked != null) MutedText(stringResource(blockText(blocked)))
            else if (c.warnings.isNotEmpty()) MutedText(stringResource(Res.string.server_upd_warned))
        }
    }
}

@Composable
internal fun VersionLine(current: String?, new: String?) {
    val change = versionChange(current, new)
    Text(
        if (change != null) isolateLtr(change) else stringResource(Res.string.server_upd_new_image),
        style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted,
    )
}

@Composable
private fun ComponentRow(c: ServerComponent, canStart: Boolean, onUpdate: () -> Unit) {
    val available = c.installed && c.status == UpdateStatus.AVAILABLE
    BesideOrBelow({
        if (available && c.blocked == null) NxButton(stringResource(Res.string.server_upd_one), onUpdate, variant = NxButtonVariant.Outline, enabled = canStart)
    }) { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(isolateLtr(componentName(c.id)), style = MaterialTheme.typography.bodyLarge, color = nexusPalette().text)
            if (available) VersionLine(c.currentVersion, c.newVersion)
            else MutedText(
                when {
                    !c.installed -> stringResource(Res.string.server_upd_not_installed)
                    c.status == UpdateStatus.CURRENT -> stringResource(Res.string.server_upd_current)
                    else -> stringResource(Res.string.server_upd_state_unknown)
                } + (c.currentVersion?.takeIf { c.installed }?.let { " · " + isolateLtr(it) } ?: ""),
            )
            c.blocked?.let { MutedText(stringResource(componentBlockText(it))) }
        }
    }
}

private const val PACKAGES_SHOWN = 5

@Composable
private fun DebianCard(d: DebianUpdates, canStart: Boolean, onInstall: () -> Unit) {
    val security = d.packages.count { it.security }
    var all by rememberFlag("server.debian.all", false)
    NxCard {
        ServerCardTitle(stringResource(Res.string.server_upd_debian))
        if (d.rebootRequired) Notice(stringResource(Res.string.server_upd_reboot_required), Lucide.TriangleAlert, nexusPalette().warning)
        if (d.packages.isEmpty()) { MutedText(stringResource(Res.string.server_upd_debian_none)); return@NxCard }
        Text(stringResource(Res.string.server_upd_debian_count, d.packages.size), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers))
        if (security > 0) Text(stringResource(Res.string.server_upd_debian_security_count, security), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers), color = nexusPalette().warning)
        // Security updates first, so the short list shows what matters.
        val sorted = d.packages.sortedByDescending { it.security }
        (if (all) sorted else sorted.take(PACKAGES_SHOWN)).forEach { PackageRow(it) }
        if (sorted.size > PACKAGES_SHOWN) NxButton(
            stringResource(if (all) Res.string.server_upd_show_less else Res.string.server_upd_show_all), { all = !all },
            variant = NxButtonVariant.Ghost, icon = if (all) Lucide.ChevronUp else Lucide.ChevronDown, needsServer = false,
        )
        if (d.restartsDocker) Notice(stringResource(Res.string.server_upd_restarts_docker), Lucide.TriangleAlert, nexusPalette().warning)
        d.blocked?.let { MutedText(stringResource(blockText(it.value))) }
        NxButton(stringResource(Res.string.server_upd_install), onInstall, icon = Lucide.Download, enabled = canStart && d.blocked == null, fullWidth = true)
    }
}

@Composable
private fun PackageRow(pkg: DebianPackage) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
            Text(isolateLtr(pkg.name), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = nexusPalette().text, modifier = Modifier.weight(1f, fill = false))
            if (pkg.security) Badge(stringResource(Res.string.server_upd_security), nexusPalette().warning)
        }
        val current = pkg.currentVersion
        Text(
            if (current == null) isolateLtr(pkg.newVersion) + " · " + stringResource(Res.string.server_upd_new_package)
            else isolateLtr("$current → ${pkg.newVersion}"),
            style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted,
        )
    }
}

/** Reboot and shut down; both ask for the password. */
@Composable
internal fun PowerSection(control: ServerControl) {
    if (control.data == null) return
    var dialog by remember { mutableStateOf<ControlDialog?>(null) }
    SectionHeader(stringResource(Res.string.server_power_title))
    NxCard {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            NxButton(stringResource(Res.string.server_power_reboot), { control.clearError(); dialog = ControlDialog.Power(PowerAction.Reboot) }, variant = NxButtonVariant.Outline, icon = Lucide.RotateCw, enabled = control.canStart)
            NxButton(stringResource(Res.string.server_power_shutdown), { control.clearError(); dialog = ControlDialog.Power(PowerAction.Shutdown) }, variant = NxButtonVariant.Danger, icon = Lucide.Power, enabled = control.canStart)
        }
        MutedText(stringResource(Res.string.server_power_shutdown_note))
    }
    dialog?.let { ControlDialogs(control, it) { dialog = null; control.clearError() } }
}

/** A calm information row (not an error). */
@Composable
internal fun Notice(text: String, icon: ImageVector = Lucide.Info, tint: Color = nexusPalette().muted) {
    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Icon(icon, null, tint = tint, modifier = Modifier.padding(top = 2.dp).size(16.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, color = nexusPalette().text)
    }
}

@Composable
private fun Badge(text: String, color: Color) {
    Text(
        text, style = MaterialTheme.typography.labelSmall, color = color, maxLines = 1,
        modifier = Modifier.border(1.dp, color.copy(alpha = 0.5f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp),
    )
}
