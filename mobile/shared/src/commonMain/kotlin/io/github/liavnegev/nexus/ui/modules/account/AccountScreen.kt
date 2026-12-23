package io.github.liavnegev.nexus.ui.modules.account

import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.SettingsCard
import io.github.liavnegev.nexus.ui.icons.Lucide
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.api.models.Role
import io.github.liavnegev.nexus.data.repo.AccountRepository
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.Led
import io.github.liavnegev.nexus.ui.LedTone
import io.github.liavnegev.nexus.ui.LabelValueRow
import io.github.liavnegev.nexus.ui.RemoteState
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import io.github.liavnegev.nexus.ui.modules.shared.FailedBlock
import io.github.liavnegev.nexus.ui.modules.shared.MutedText
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import kotlinx.coroutines.CancellationException
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Instant

/**
 * Native Account page (ADR-025). The web's /account is Settings (it redirects there): profile,
 * e-mail, password, display and, for admins, registration. Those forms live on the Settings screen;
 * this page shows who is signed in, the two-step sign-in state, and opens Settings.
 */
@Composable
fun AccountScreen(ctx: ModuleContext) {
    val repo = ctx.repo ?: return
    val account = remember(repo) { AccountRepository(repo) }
    val scope = rememberCoroutineScope()
    val me = remember(account) { RemoteState(scope) { account.me() } }
    LaunchedEffect(me) { me.refresh() }
    var twoFactor by remember { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(me.data) {
        val d = me.data ?: return@LaunchedEffect
        ctx.app.applyMe(d)
        try { twoFactor = account.twoFactorEnabled(d) } catch (e: CancellationException) { throw e } catch (e: Exception) { twoFactor = null }
    }

    ModuleScaffold(ctx, onRefresh = { me.refresh() }, title = stringResource(Res.string.module_account), offlineSinceMs = me.offlineSinceMs) {
        val data = me.data
        if (data == null) {
            if (me.failed) FailedBlock({ me.refresh() }) else LoadingSkeleton(SkeletonKind.Cards, Modifier.padding(NexusSpace.lg))
            return@ModuleScaffold
        }
        val u = data.user
        PageColumn {
            SettingsCard(title = u.name) {
                u.username?.let { LabelValueRow(stringResource(Res.string.settings_profile_username), it) }
                LabelValueRow(stringResource(Res.string.account_email), u.email)
                LabelValueRow(stringResource(Res.string.account_role), stringResource(if (u.role == Role.ADMIN) Res.string.admin_role_admin else Res.string.admin_role_member))
                runCatching { Instant.parse(u.createdAt) }.getOrNull()?.let { LabelValueRow(stringResource(Res.string.account_member_since), formatInstant(it)) }
            }
            SettingsCard(title = stringResource(Res.string.account_two_factor_title)) {
                val tf = twoFactor
                androidx.compose.foundation.layout.Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically, horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(8.dp)) {
                    Led(if (tf == true) LedTone.Ok else LedTone.Off)
                    Text(
                        stringResource(when (tf) { true -> Res.string.account_two_factor_on; false -> Res.string.account_two_factor_off; null -> Res.string.account_two_factor_unknown }),
                        style = MaterialTheme.typography.bodyMedium, color = nexusPalette().text,
                    )
                }
                MutedText(stringResource(Res.string.account_two_factor_explain))
            }
            NxButton(stringResource(Res.string.account_open_settings), onClick = { ctx.app.navigate(Screen.Settings) }, fullWidth = true, icon = Lucide.Settings)
            MutedText(stringResource(Res.string.account_settings_hint))
            if (u.role == Role.ADMIN) {
                NxButton(stringResource(Res.string.module_admin), onClick = { ctx.app.navigate(Screen.Module(io.github.liavnegev.nexus.ui.modules.Destination.ADMIN)) }, variant = NxButtonVariant.Outline, fullWidth = true, icon = Lucide.ShieldCheck)
            }
        }
    }
}
