package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.SetupError
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxTextField
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

/** The error line for a failed address check; shared by setup and Settings > Server addresses. */
fun setupErrorText(e: SetupError): StringResource = when (e) {
    SetupError.Invalid -> Res.string.setup_error_invalid
    SetupError.Cleartext -> Res.string.setup_error_http
    SetupError.Unreachable -> Res.string.setup_error_unreachable
    SetupError.NotNexus -> Res.string.setup_error_not_nexus
}

/** The centred brand lockup above the auth card, as on the web /login page. */
@Composable
fun AuthFrame(content: @Composable ColumnScope.() -> Unit) {
    val p = nexusPalette()
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(NexusSpace.xl),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.xl, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Wordmark(byline = true)
        Text(stringResource(Res.string.shell_tagline), style = MaterialTheme.typography.bodyMedium, color = p.muted, textAlign = TextAlign.Center)
        NxCard(Modifier.fillMaxWidth().widthIn(max = 420.dp), spacing = NexusSpace.lg, content = content)
    }
}

@Composable
fun SetupScreen(app: AppController) {
    val p = nexusPalette()
    var text by remember { mutableStateOf(app.serverUrl.orEmpty()) }
    val canConnect = !app.setupBusy && text.isNotBlank()
    AuthFrame {
        Text(stringResource(Res.string.setup_title), style = NexusType.cardTitle(stringResource(Res.string.setup_title)), color = p.text)
        MutedText(stringResource(Res.string.setup_hint))
        NxTextField(
            value = text, onValueChange = { text = it },
            label = stringResource(Res.string.setup_address),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { if (canConnect) app.connect(text) }),
            isError = app.setupError != null,
            supportingText = app.setupError?.let { stringResource(setupErrorText(it)) },
        )
        NxButton(
            stringResource(if (app.setupBusy) Res.string.setup_checking else Res.string.setup_connect),
            onClick = { app.connect(text) }, enabled = canConnect, fullWidth = true,
        )
    }
}
