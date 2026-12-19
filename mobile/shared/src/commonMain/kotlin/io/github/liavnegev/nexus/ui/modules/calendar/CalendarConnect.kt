package io.github.liavnegev.nexus.ui.modules.calendar

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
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
import io.github.liavnegev.nexus.ui.NexusCard
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.m1.M1ErrorBanner
import io.github.liavnegev.nexus.ui.modules.m1.googleLinkUrl
import io.github.liavnegev.nexus.ui.modules.m1.serverOrigin
import org.jetbrains.compose.resources.stringResource

private const val CALLBACK_PATH = "/api/v1/calendar/oauth/callback"

private fun originOf(url: String?): String? {
    if (url.isNullOrBlank()) return null
    val m = Regex("^(https?://[^/]+)").find(url) ?: return null
    return m.groupValues[1]
}

/**
 * Shown to the owner until Google is linked: the server's own Google client when it has one, else
 * a form for the person's own OAuth client. The consent step itself opens the browser once.
 */
@Composable
fun ConnectPanel(ctx: ModuleContext, model: CalendarModel, data: CalendarData) {
    val account = data.account
    val server = data.serverClient
    var showForm by remember { mutableStateOf(account == null && !server.configured) }
    // Google returns only to the address the client was saved with, so the consent flow starts there.
    val returnOrigin = originOf(account?.redirectUri?.ifEmpty { null } ?: server.redirectUri)
    val startUrl = if (returnOrigin != null) returnOrigin + "/api/v1/calendar/oauth/start" else googleLinkUrl(ctx)
    val link = { ctx.app.openExternal(startUrl) }

    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        account?.lastError?.let { Text(stringResource(Res.string.calendar_last_error, it), color = nexusPalette().warning, style = MaterialTheme.typography.bodyMedium) }
        model.error?.let { M1ErrorBanner(calendarErrorText(it)) }
        when {
            account == null && server.configured && !showForm -> NexusCard(title = stringResource(Res.string.calendar_server_title)) {
                Text(stringResource(Res.string.calendar_server_body), style = MaterialTheme.typography.bodyMedium)
                if (server.redirectUri == null) {
                    Text(stringResource(Res.string.calendar_server_needs_https), color = nexusPalette().warning, style = MaterialTheme.typography.bodyMedium)
                } else {
                    Button(onClick = link) { Text(stringResource(Res.string.m1_link_google)) }
                }
                OutlinedButton(onClick = { showForm = true }) { Text(stringResource(Res.string.calendar_own_client)) }
                Text(stringResource(Res.string.calendar_tasks_note), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            account != null && !showForm -> NexusCard(title = stringResource(Res.string.calendar_authorize_title)) {
                Text(stringResource(Res.string.calendar_authorize_body), style = MaterialTheme.typography.bodyMedium)
                Button(onClick = link) { Text(stringResource(Res.string.calendar_authorize)) }
                OutlinedButton(onClick = { showForm = true }) { Text(stringResource(Res.string.calendar_change_client)) }
            }
            else -> OwnClientForm(ctx, model, hasOther = account != null || server.configured, onBack = { showForm = false }, onSaved = { redirect ->
                val origin = originOf(redirect) ?: serverOrigin(ctx)
                ctx.app.openExternal("$origin/api/v1/calendar/oauth/start")
            })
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
    NexusCard(title = stringResource(Res.string.calendar_connect_title)) {
        Text(stringResource(Res.string.calendar_connect_intro), style = MaterialTheme.typography.bodyMedium)
        Text(stringResource(Res.string.calendar_steps), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(redirect, { redirect = it.trim() }, label = { Text(stringResource(Res.string.calendar_redirect_uri)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
        if (insecure) Text(stringResource(Res.string.calendar_connect_insecure), color = nexusPalette().warning, style = MaterialTheme.typography.bodySmall)
        OutlinedTextField(clientId, { clientId = it }, label = { Text(stringResource(Res.string.calendar_client_id)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(
            secret, { secret = it }, label = { Text(stringResource(Res.string.calendar_client_secret)) }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth(),
        )
        Text(stringResource(Res.string.calendar_connect_stored), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Button(
            enabled = !model.busy && !insecure && clientId.trim().length >= 10 && secret.trim().length >= 10,
            onClick = { model.saveClient(clientId, secret, redirect) { onSaved(redirect) } },
        ) { Text(stringResource(Res.string.calendar_save_and_connect)) }
        if (hasOther) TextButton(onClick = onBack) { Text(stringResource(Res.string.calendar_connect_back)) }
    }
}
