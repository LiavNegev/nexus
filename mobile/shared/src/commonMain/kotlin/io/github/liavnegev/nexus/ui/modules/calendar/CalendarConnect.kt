package io.github.liavnegev.nexus.ui.modules.calendar

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.input.PasswordVisualTransformation
import io.github.liavnegev.nexus.data.repo.CalendarData
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.calendar_authorize
import io.github.liavnegev.nexus.resources.calendar_authorize_body
import io.github.liavnegev.nexus.resources.calendar_authorize_title
import io.github.liavnegev.nexus.resources.calendar_change_client
import io.github.liavnegev.nexus.resources.calendar_client_id
import io.github.liavnegev.nexus.resources.calendar_client_secret
import io.github.liavnegev.nexus.resources.calendar_connect_back
import io.github.liavnegev.nexus.resources.calendar_connect_insecure
import io.github.liavnegev.nexus.resources.calendar_connect_intro
import io.github.liavnegev.nexus.resources.calendar_connect_stored
import io.github.liavnegev.nexus.resources.calendar_connect_title
import io.github.liavnegev.nexus.resources.calendar_last_error
import io.github.liavnegev.nexus.resources.calendar_own_client
import io.github.liavnegev.nexus.resources.calendar_redirect_uri
import io.github.liavnegev.nexus.resources.calendar_save_and_connect
import io.github.liavnegev.nexus.resources.calendar_server_body
import io.github.liavnegev.nexus.resources.calendar_server_needs_https
import io.github.liavnegev.nexus.resources.calendar_server_title
import io.github.liavnegev.nexus.resources.calendar_steps
import io.github.liavnegev.nexus.resources.calendar_tasks_note
import io.github.liavnegev.nexus.resources.m1_link_google
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxTextField
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.m1.M1ErrorBanner
import io.github.liavnegev.nexus.ui.modules.m1.serverOrigin
import org.jetbrains.compose.resources.stringResource

private const val CALLBACK_PATH = "/api/v1/calendar/oauth/callback"

/**
 * Shown to the owner until Google is linked: the server's own Google client when it has one, else
 * a form for the person's own OAuth client. The consent step itself opens the browser once.
 */
@Composable
fun ConnectPanel(ctx: ModuleContext, model: CalendarModel, data: CalendarData) {
    val account = data.account
    val server = data.serverClient
    var showForm by remember { mutableStateOf(account == null && !server.configured) }
    // The server answers a one-time link on the host Google returns to (it knows the redirect URI).
    val link = io.github.liavnegev.nexus.ui.modules.m1.rememberGoogleLinker(ctx)

    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        account?.lastError?.let { Text(stringResource(Res.string.calendar_last_error, it), color = nexusPalette().warning, style = MaterialTheme.typography.bodyMedium) }
        model.error?.let { M1ErrorBanner(calendarErrorText(it)) }
        when {
            account == null && server.configured && !showForm -> NxCard {
                SectionHeader(stringResource(Res.string.calendar_server_title))
                Text(stringResource(Res.string.calendar_server_body), style = MaterialTheme.typography.bodyMedium)
                if (server.redirectUri == null) {
                    Text(stringResource(Res.string.calendar_server_needs_https), color = nexusPalette().warning, style = MaterialTheme.typography.bodyMedium)
                } else {
                    NxButton(stringResource(Res.string.m1_link_google), link)
                }
                NxButton(stringResource(Res.string.calendar_own_client), { showForm = true }, variant = NxButtonVariant.Outline)
                MutedText(stringResource(Res.string.calendar_tasks_note))
            }
            account != null && !showForm -> NxCard {
                SectionHeader(stringResource(Res.string.calendar_authorize_title))
                Text(stringResource(Res.string.calendar_authorize_body), style = MaterialTheme.typography.bodyMedium)
                NxButton(stringResource(Res.string.calendar_authorize), link)
                NxButton(stringResource(Res.string.calendar_change_client), { showForm = true }, variant = NxButtonVariant.Outline)
            }
            else -> OwnClientForm(ctx, model, hasOther = account != null || server.configured, onBack = { showForm = false }, onSaved = { _ -> link() })
        }
    }
}

@Composable
private fun OwnClientForm(ctx: ModuleContext, model: CalendarModel, hasOther: Boolean, onBack: () -> Unit, onSaved: (String) -> Unit) {
    var clientId by remember { mutableStateOf("") }
    var secret by remember { mutableStateOf("") }
    // Google refuses plain-http redirect addresses, except on localhost.
    var redirect by remember { mutableStateOf(serverOrigin(ctx) + CALLBACK_PATH) }
    val insecure = !redirect.startsWith("https://") && !redirect.startsWith("http://localhost")
    NxCard {
        SectionHeader(stringResource(Res.string.calendar_connect_title))
        Text(stringResource(Res.string.calendar_connect_intro), style = MaterialTheme.typography.bodyMedium)
        MutedText(stringResource(Res.string.calendar_steps))
        NxTextField(redirect, { redirect = it.trim() }, label = stringResource(Res.string.calendar_redirect_uri))
        if (insecure) Text(stringResource(Res.string.calendar_connect_insecure), color = nexusPalette().warning, style = MaterialTheme.typography.bodySmall)
        NxTextField(clientId, { clientId = it }, label = stringResource(Res.string.calendar_client_id))
        NxTextField(secret, { secret = it }, label = stringResource(Res.string.calendar_client_secret), visualTransformation = PasswordVisualTransformation())
        MutedText(stringResource(Res.string.calendar_connect_stored))
        NxButton(
            stringResource(Res.string.calendar_save_and_connect),
            onClick = { model.saveClient(clientId, secret, redirect) { onSaved(redirect) } },
            enabled = !model.busy && !insecure && clientId.trim().length >= 10 && secret.trim().length >= 10,
        )
        if (hasOther) NxButton(stringResource(Res.string.calendar_connect_back), onBack, variant = NxButtonVariant.Ghost)
    }
}
