package io.github.liavnegev.nexus.ui.modules.admin

import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.layout.Arrangement
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.ui.icons.Lucide
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.AdminRepository
import io.github.liavnegev.nexus.data.repo.AdminUser
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.RemoteState
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.modules.shared.ChipChoice
import io.github.liavnegev.nexus.ui.modules.shared.ErrorLine
import io.github.liavnegev.nexus.ui.modules.shared.FailedBlock
import io.github.liavnegev.nexus.ui.modules.shared.MutedText
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import io.github.liavnegev.nexus.ui.modules.shared.PasswordDialog
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Instant

private enum class UserStep { Delete, ResetTwoFactor }

@Composable
internal fun roleLabel(role: String) = stringResource(if (role == "admin") Res.string.admin_role_admin else Res.string.admin_role_member)

@Composable
internal fun UsersTab(admin: AdminRepository, myId: String?) {
    val scope = rememberCoroutineScope()
    val users = remember(admin) { RemoteState(scope) { admin.users() } }
    LaunchedEffect(users) { users.refresh() }
    OnAppRefresh { users.refresh() }
    var error by remember { mutableStateOf<StringResource?>(null) }
    var pending by remember { mutableStateOf<Pair<AdminUser, UserStep>?>(null) }
    var dialogError by remember { mutableStateOf<StringResource?>(null) }
    var busy by remember { mutableStateOf(false) }

    PageColumn {
        error?.let { ErrorLine(stringResource(it)) }
        val list = users.data?.users
        if (list == null) {
            if (users.failed) FailedBlock({ users.refresh() }) else LoadingSkeleton(SkeletonKind.Cards)
        } else list.forEach { u ->
            NxCard {
                val heading = u.name + if (u.id == myId) " " + stringResource(Res.string.admin_you) else ""
                Text(heading, style = NexusType.cardTitle(heading), color = nexusPalette().text)
                Text(u.email, style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted)
                ChipChoice(listOf("admin", "member"), u.role, { roleLabel(it) }) { role ->
                    if (role != u.role) scope.launch {
                        error = null
                        try { admin.setRole(u.id, role) }
                        catch (e: CancellationException) { throw e }
                        catch (e: UnauthorizedException) { }
                        catch (e: Exception) { error = adminErrorRes(e) }
                        users.refresh()
                    }
                }
                val joined = formatInstantOrNull(u.createdAt)
                MutedText(
                    stringResource(Res.string.admin_two_factor) + ": " + stringResource(if (u.twoFactorEnabled) Res.string.admin_on else Res.string.admin_off) +
                        (joined?.let { " · " + stringResource(Res.string.admin_joined) + " " + it } ?: ""),
                )
                if (u.id != myId) Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    if (u.twoFactorEnabled) NxButton(stringResource(Res.string.admin_reset_two_factor), { dialogError = null; pending = u to UserStep.ResetTwoFactor }, variant = NxButtonVariant.Outline, icon = Lucide.KeyRound)
                    NxButton(stringResource(Res.string.admin_delete), { dialogError = null; pending = u to UserStep.Delete }, variant = NxButtonVariant.Ghost, icon = Lucide.Trash2)
                }
            }
        }
    }

    pending?.let { (u, step) ->
        val del = step == UserStep.Delete
        PasswordDialog(
            title = stringResource(if (del) Res.string.admin_delete_title else Res.string.admin_reset_title, u.name),
            body = stringResource(if (del) Res.string.admin_delete_intro else Res.string.admin_reset_intro),
            confirmLabel = stringResource(if (del) Res.string.admin_confirm_delete else Res.string.admin_confirm_reset),
            error = dialogError?.let { stringResource(it) }, busy = busy, danger = true,
            onConfirm = { password ->
                scope.launch {
                    busy = true; dialogError = null
                    try {
                        if (del) admin.deleteUser(u.id, password) else admin.resetTwoFactor(u.id, password)
                        pending = null; users.refresh()
                    } catch (e: CancellationException) { throw e }
                    catch (e: UnauthorizedException) { }
                    catch (e: Exception) { dialogError = adminErrorRes(e) }
                    finally { busy = false }
                }
            },
            onDismiss = { pending = null },
        )
    }
}

/** Local short date of an ISO timestamp, or null when it does not parse. */
@Composable
private fun formatInstantOrNull(iso: String): String? = runCatching { Instant.parse(iso) }.getOrNull()?.let { formatInstant(it) }
