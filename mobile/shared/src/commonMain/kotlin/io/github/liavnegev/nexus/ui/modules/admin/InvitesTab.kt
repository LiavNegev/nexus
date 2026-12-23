@file:Suppress("DEPRECATION")

package io.github.liavnegev.nexus.ui.modules.admin

import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxTextField
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.SettingsCard
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.ui.icons.Lucide
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.AdminRepository
import io.github.liavnegev.nexus.data.repo.InviteRow
import io.github.liavnegev.nexus.data.repo.InviteStatus
import io.github.liavnegev.nexus.data.repo.inviteDays
import io.github.liavnegev.nexus.data.repo.inviteEmailOk
import io.github.liavnegev.nexus.data.repo.inviteStatus
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.RemoteState
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.modules.shared.ChipChoice
import io.github.liavnegev.nexus.ui.modules.shared.ConfirmDialog
import io.github.liavnegev.nexus.ui.modules.shared.ErrorLine
import io.github.liavnegev.nexus.ui.modules.shared.FailedBlock
import io.github.liavnegev.nexus.ui.modules.shared.MutedText
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Clock
import kotlin.time.Instant

@Composable
internal fun InvitesTab(admin: AdminRepository) {
    val scope = rememberCoroutineScope()
    val invites = remember(admin) { RemoteState(scope) { admin.invites() } }
    LaunchedEffect(invites) { invites.refresh() }
    OnAppRefresh { invites.refresh() }
    var email by remember { mutableStateOf("") }
    var role by remember { mutableStateOf("member") }
    var days by remember { mutableStateOf("7") }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    // The link exists only in this answer: shown once, gone when the page changes.
    var link by remember { mutableStateOf<String?>(null) }
    var copied by remember { mutableStateOf(false) }
    var revoking by remember { mutableStateOf<InviteRow?>(null) }
    val clipboard = LocalClipboardManager.current
    val valid = inviteEmailOk(email) && inviteDays(days) != null

    PageColumn {
        SettingsCard(title = stringResource(Res.string.admin_invite_create_title)) {
            NxTextField(
                value = email, onValueChange = { email = it }, isError = !inviteEmailOk(email),
                label = stringResource(Res.string.admin_invite_email),
                placeholder = stringResource(Res.string.admin_invite_email_placeholder),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            )
            MutedText(stringResource(Res.string.admin_invite_role))
            ChipChoice(listOf("member", "admin"), role, { roleLabel(it) }) { role = it }
            NxTextField(
                value = days, onValueChange = { days = it.filter(Char::isDigit).take(2) }, isError = inviteDays(days) == null,
                label = stringResource(Res.string.admin_invite_days),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            )
            if (failed) ErrorLine(stringResource(Res.string.admin_invite_error))
            NxButton(
                stringResource(Res.string.admin_invite_create), fullWidth = true,
                enabled = valid && !busy,
                onClick = {
                    scope.launch {
                        busy = true; failed = false; copied = false
                        try {
                            link = admin.createInvite(email.trim().ifEmpty { null }, role, inviteDays(days)!!).url
                            invites.refresh()
                        } catch (e: CancellationException) { throw e }
                        catch (e: UnauthorizedException) { }
                        catch (e: Exception) { failed = true }
                        finally { busy = false }
                    }
                },
            )
            link?.let { url ->
                SettingsCard(title = stringResource(Res.string.admin_invite_link_title)) {
                    MutedText(stringResource(Res.string.admin_invite_link_hint))
                    Text(url, style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().text)
                    NxButton(
                        stringResource(if (copied) Res.string.admin_invite_copied else Res.string.admin_invite_copy),
                        onClick = { clipboard.setText(AnnotatedString(url)); copied = true },
                        variant = NxButtonVariant.Outline, icon = if (copied) Lucide.Check else Lucide.Copy,
                    )
                }
            }
        }

        SectionHeader(stringResource(Res.string.admin_tab_invites))
        val list = invites.data?.invites
        if (list == null) {
            if (invites.failed) FailedBlock({ invites.refresh() }) else LoadingSkeleton(SkeletonKind.Cards)
        } else if (list.isEmpty()) {
            NxCard { MutedText(stringResource(Res.string.admin_invite_empty)) }
        } else list.forEach { inv ->
            val status = inviteStatus(inv, Clock.System.now().toEpochMilliseconds())
            NxCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    val who = inv.email ?: stringResource(Res.string.admin_invite_any_email)
                    Text(who, style = NexusType.cardTitle(who), color = nexusPalette().text, modifier = Modifier.weight(1f))
                    Text(roleLabel(inv.role), style = MaterialTheme.typography.labelMedium, color = nexusPalette().muted)
                }
                val exp = runCatching { Instant.parse(inv.expiresAt) }.getOrNull()?.let { formatInstant(it) }.orEmpty()
                Text(
                    stringResource(when (status) { InviteStatus.Open -> Res.string.admin_invite_open; InviteStatus.Used -> Res.string.admin_invite_used; InviteStatus.Expired -> Res.string.admin_invite_expired }) +
                        (inv.usedBy?.let { " (${it.name})" } ?: "") + " · " + stringResource(Res.string.admin_invite_expires) + " " + exp,
                    style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted,
                )
                NxButton(stringResource(Res.string.admin_invite_revoke), onClick = { revoking = inv }, variant = NxButtonVariant.Ghost, icon = Lucide.Trash2)
            }
        }
    }

    revoking?.let { inv ->
        ConfirmDialog(
            title = stringResource(Res.string.admin_invite_revoke_confirm), body = null,
            confirmLabel = stringResource(Res.string.admin_invite_revoke), danger = true,
            onConfirm = {
                revoking = null
                scope.launch {
                    try { admin.revokeInvite(inv.id) } catch (e: CancellationException) { throw e } catch (e: Exception) { failed = true }
                    invites.refresh()
                }
            },
            onDismiss = { revoking = null },
        )
    }
}
