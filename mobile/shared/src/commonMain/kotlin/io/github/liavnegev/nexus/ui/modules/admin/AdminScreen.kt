package io.github.liavnegev.nexus.ui.modules.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import io.github.liavnegev.nexus.data.ApiException
import kotlinx.coroutines.CancellationException
import io.github.liavnegev.nexus.data.repo.AdminRepository
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import io.github.liavnegev.nexus.ui.modules.shared.ChipChoice
import io.github.liavnegev.nexus.ui.modules.shared.FailedBlock
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

private enum class AdminTab { Users, Invites, Audit, Settings }

/** Native Admin page (admin only, ADR-025): users, invites, audit log and the registration setting. */
@Composable
fun AdminScreen(ctx: ModuleContext) {
    val repo = ctx.repo ?: return
    val admin = remember(repo) { AdminRepository(repo) }
    var tab by rememberSaveable { mutableStateOf(AdminTab.Users) }
    // Who is signed in, so the list can mark "you" and hide self-delete (from the cached /me).
    var myId by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(repo) { try { myId = repo.me().value.user.id } catch (e: CancellationException) { throw e } catch (e: Exception) { } }
    ModuleScaffold(ctx, title = stringResource(Res.string.module_admin)) {
        Column(Modifier.padding(horizontal = NexusSpace.lg).padding(top = NexusSpace.sm)) {
            ChipChoice(AdminTab.entries, tab, {
                stringResource(when (it) {
                    AdminTab.Users -> Res.string.admin_tab_users
                    AdminTab.Invites -> Res.string.admin_tab_invites
                    AdminTab.Audit -> Res.string.admin_tab_audit
                    AdminTab.Settings -> Res.string.admin_tab_settings
                })
            }) { tab = it }
        }
        when (tab) {
            AdminTab.Users -> UsersTab(admin, myId)
            AdminTab.Invites -> InvitesTab(admin)
            AdminTab.Audit -> AuditTab(admin)
            AdminTab.Settings -> RegistrationTab(admin)
        }
    }
}

/** Server `{error}` code of a failed admin call -> the sentence the web shows. */
internal fun adminErrorRes(e: Throwable): StringResource = when ((e as? ApiException)?.code) {
    "last_admin" -> Res.string.admin_err_last_admin
    "cannot_delete_self" -> Res.string.admin_err_cannot_delete_self
    "wrong_password", "invalid_password" -> Res.string.admin_err_wrong_password
    "locked" -> Res.string.admin_err_locked
    else -> Res.string.admin_err_failed
}
