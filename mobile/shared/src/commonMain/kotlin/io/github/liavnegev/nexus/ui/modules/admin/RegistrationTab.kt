package io.github.liavnegev.nexus.ui.modules.admin

import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.ui.SettingsCard
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.api.models.RegistrationMode
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.AdminRepository
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.modules.shared.ChipChoice
import io.github.liavnegev.nexus.ui.modules.shared.ErrorLine
import io.github.liavnegev.nexus.ui.modules.shared.MutedText
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

/** Who may create an account (admin setting). Takes effect at once and is audited by the server. */
@Composable
internal fun RegistrationTab(admin: AdminRepository) {
    val scope = rememberCoroutineScope()
    var mode by remember { mutableStateOf<RegistrationMode?>(null) }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf<Boolean?>(null) } // true saved, false failed
    suspend fun load() {
        try { mode = admin.settings().registration.mode; status = null }
        catch (e: CancellationException) { throw e } catch (e: Exception) { if (mode == null) status = false }
    }
    LaunchedEffect(admin) { load() }
    OnAppRefresh { load() }
    PageColumn {
        SettingsCard(title = stringResource(Res.string.settings_section_registration)) {
            MutedText(stringResource(Res.string.settings_registration_intro))
            val cur = mode
            if (cur != null) {
                ChipChoice(RegistrationMode.entries, cur, { m ->
                    stringResource(when (m) {
                        RegistrationMode.OPEN -> Res.string.settings_registration_open
                        RegistrationMode.INVITE_ONLY -> Res.string.settings_registration_invite_only
                        RegistrationMode.CLOSED -> Res.string.settings_registration_closed
                    })
                }) { next ->
                    if (next != cur && !busy) scope.launch {
                        busy = true; status = null
                        try { mode = admin.setRegistration(next).registration.mode; status = true }
                        catch (e: CancellationException) { throw e }
                        catch (e: UnauthorizedException) { }
                        catch (e: Exception) { status = false }
                        finally { busy = false }
                    }
                }
                Text(
                    stringResource(when (cur) {
                        RegistrationMode.OPEN -> Res.string.settings_registration_open_desc
                        RegistrationMode.INVITE_ONLY -> Res.string.admin_reg_invite_only_desc
                        RegistrationMode.CLOSED -> Res.string.settings_registration_closed_desc
                    }),
                    style = MaterialTheme.typography.bodyMedium, color = nexusPalette().text,
                )
                if (cur == RegistrationMode.OPEN) Text(stringResource(Res.string.settings_registration_open_warning), color = nexusPalette().warning, style = MaterialTheme.typography.bodyMedium)
            } else if (status == null) MutedText(stringResource(Res.string.loading))
            when (status) {
                true -> Text(stringResource(Res.string.settings_registration_saved), color = nexusPalette().success, style = MaterialTheme.typography.bodyMedium)
                false -> ErrorLine(stringResource(Res.string.settings_registration_failed))
                null -> {}
            }
        }
    }
}
