package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.SetupError
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

/** The error line for a failed address check; shared by setup and Settings > Server addresses. */
fun setupErrorText(e: SetupError): StringResource = when (e) {
    SetupError.Invalid -> Res.string.setup_error_invalid
    SetupError.Cleartext -> Res.string.setup_error_http
    SetupError.Unreachable -> Res.string.setup_error_unreachable
    SetupError.NotNexus -> Res.string.setup_error_not_nexus
}

@Composable
fun SetupScreen(app: AppController) {
    var text by remember { mutableStateOf(app.serverUrl.orEmpty()) }
    val canConnect = !app.setupBusy && text.isNotBlank()
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(NexusSpace.xl),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.lg, Alignment.CenterVertically),
    ) {
        Wordmark()
        Text(stringResource(Res.string.setup_title), style = MaterialTheme.typography.headlineMedium)
        Text(stringResource(Res.string.setup_hint), color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(
            value = text, onValueChange = { text = it },
            label = { Text(stringResource(Res.string.setup_address)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { if (canConnect) app.connect(text) }),
            isError = app.setupError != null,
            modifier = Modifier.fillMaxWidth(),
        )
        app.setupError?.let { Text(stringResource(setupErrorText(it)), color = MaterialTheme.colorScheme.error) }
        Button(onClick = { app.connect(text) }, enabled = canConnect, modifier = Modifier.fillMaxWidth()) {
            if (app.setupBusy) CircularProgressIndicator(Modifier.padding(end = NexusSpace.sm), strokeWidth = 2.dp)
            Text(stringResource(if (app.setupBusy) Res.string.setup_checking else Res.string.setup_connect))
        }
    }
}
