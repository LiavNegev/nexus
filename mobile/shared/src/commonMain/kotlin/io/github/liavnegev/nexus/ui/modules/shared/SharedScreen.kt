package io.github.liavnegev.nexus.ui.modules.shared

import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.ui.icons.Lucide
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.unit.dp
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.api.models.Permission
import io.github.liavnegev.nexus.api.models.SharedByMe
import io.github.liavnegev.nexus.api.models.ShareableModule
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.SHARE_GROUPS
import io.github.liavnegev.nexus.data.repo.SharingRepository
import io.github.liavnegev.nexus.data.repo.destinationOf
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.RemoteState
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

@Composable
internal fun groupLabel(m: ShareableModule) = stringResource(
    when (m) {
        ShareableModule.SHOPPING -> Res.string.shared_group_shopping
        ShareableModule.CALENDAR -> Res.string.shared_group_calendar
        ShareableModule.TASKS -> Res.string.shared_group_tasks
        ShareableModule.SMART_HOME -> Res.string.shared_group_smart_home
    },
)

@Composable
internal fun moduleName(m: ShareableModule) = stringResource(
    when (m) {
        ShareableModule.SHOPPING -> Res.string.module_shopping
        ShareableModule.CALENDAR -> Res.string.module_calendar
        ShareableModule.TASKS -> Res.string.module_tasks
        ShareableModule.SMART_HOME -> Res.string.module_smartHome
    },
)

/** What a share is about: the calendar or list name, or the whole module. */
@Composable
internal fun shareLabel(module: ShareableModule, itemKey: String?, itemName: String?) = when {
    itemKey == null -> stringResource(
        when (module) {
            ShareableModule.SHOPPING -> Res.string.shared_whole_shopping
            ShareableModule.CALENDAR -> Res.string.shared_whole_calendar
            ShareableModule.TASKS -> Res.string.shared_whole_tasks
            ShareableModule.SMART_HOME -> Res.string.shared_whole_smart_home
        },
    )
    else -> itemName ?: stringResource(Res.string.shared_item_gone)
}

@Composable
internal fun permissionLabel(p: Permission) = stringResource(if (p == Permission.EDIT) Res.string.shared_edit else Res.string.shared_view)

/** Native Shared area (ADR-025): shared with me (tap to open) and shared by me (change permission, revoke). */
@Composable
fun SharedScreen(ctx: ModuleContext) {
    val repo = ctx.repo ?: return
    val sharing = remember(repo) { SharingRepository(repo) }
    val scope = rememberCoroutineScope()
    val overview = remember(sharing) { RemoteState(scope) { sharing.overview() } }
    // Someone else may share or revoke while this page is open.
    LaunchedEffect(overview) { while (true) { overview.refresh(); delay(10_000) } }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    var revoking by remember { mutableStateOf<SharedByMe?>(null) }

    fun change(block: suspend () -> Unit) {
        scope.launch {
            busy = true; failed = false
            try { block() }
            catch (e: CancellationException) { throw e }
            catch (e: UnauthorizedException) { }
            catch (e: Exception) { failed = true }
            overview.refresh(); busy = false
        }
    }

    ModuleScaffold(ctx, onRefresh = { overview.refresh() }, title = stringResource(Res.string.module_shared), offlineSinceMs = overview.offlineSinceMs) {
        val data = overview.data
        if (data == null) {
            if (overview.failed) FailedBlock({ overview.refresh() }) else LoadingSkeleton(SkeletonKind.Cards, Modifier.padding(NexusSpace.lg))
        } else PageColumn {
            MutedText(stringResource(Res.string.shared_intro))
            if (failed) ErrorLine(stringResource(Res.string.shared_error))

            SectionHeader(stringResource(Res.string.shared_with_me))
            if (data.sharedWithMe.isEmpty()) MutedText(stringResource(Res.string.shared_with_me_empty))
            SHARE_GROUPS.forEach { group ->
                val items = data.sharedWithMe.filter { it.module == group }
                if (items.isEmpty()) return@forEach
                MutedText(groupLabel(group))
                items.forEach { s ->
                    val (dest, instance) = destinationOf(s.module, s.href, s.instanceId)
                    NxCard(onClick = { ctx.app.navigate(Screen.Module(dest, instance)) }) {
                        val label = shareLabel(s.module, s.itemKey, s.itemName)
                        Text(label, style = NexusType.cardTitle(label), color = nexusPalette().text)
                        MutedText(stringResource(Res.string.shared_by, s.owner.name))
                        MutedText(permissionLabel(s.permission))
                    }
                }
            }

            SectionHeader(stringResource(Res.string.shared_by_me))
            if (data.sharedByMe.isEmpty()) MutedText(stringResource(Res.string.shared_by_me_empty))
            data.sharedByMe.forEach { s ->
                NxCard {
                    val label = shareLabel(s.module, s.itemKey, s.itemName) + " · " + moduleName(s.module)
                    Text(label, style = NexusType.cardTitle(label), color = nexusPalette().text)
                    MutedText(stringResource(Res.string.shared_for) + " " + s.grantee.name + " (" + s.grantee.email + ")")
                    ChipChoice(Permission.entries, s.permission, { permissionLabel(it) }) { p ->
                        if (p != s.permission && !busy) change { sharing.setPermission(s.instanceId, s.shareId, p) }
                    }
                    NxButton(stringResource(Res.string.shared_revoke), onClick = { revoking = s }, variant = NxButtonVariant.Ghost, enabled = !busy, icon = Lucide.Trash2)
                }
            }
        }
    }

    revoking?.let { s ->
        ConfirmDialog(
            title = stringResource(Res.string.shared_revoke_confirm, shareLabel(s.module, s.itemKey, s.itemName), s.grantee.name),
            body = null, confirmLabel = stringResource(Res.string.shared_revoke), danger = true,
            onConfirm = { revoking = null; change { sharing.revoke(s.instanceId, s.shareId) } },
            onDismiss = { revoking = null },
        )
    }
}
