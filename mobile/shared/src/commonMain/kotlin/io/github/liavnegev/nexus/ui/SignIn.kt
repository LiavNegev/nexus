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
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.auth.SignInError
import io.github.liavnegev.nexus.auth.SignInStep
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import org.jetbrains.compose.resources.stringResource

/** In-app sign-in (ADR-025 point 2): password, then a 2FA code when the account has one. */
@Composable
fun SignInScreen(app: AppController) {
    val flow = app.signIn
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }
    var backupCode by remember { mutableStateOf("") }
    var useBackup by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(NexusSpace.xl),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.lg, Alignment.CenterVertically),
    ) {
        Wordmark()
        Text(
            stringResource(if (flow.step == SignInStep.Code) Res.string.signin_code_title else Res.string.signin_title),
            style = MaterialTheme.typography.headlineMedium,
        )
        Text(app.serverUrl.orEmpty(), color = MaterialTheme.colorScheme.onSurfaceVariant)

        if (flow.step == SignInStep.Password) {
            Text(stringResource(Res.string.signin_hint))
            val canSubmit = !flow.busy && email.isNotBlank() && password.isNotEmpty()
            OutlinedTextField(
                email, { email = it },
                label = { Text(stringResource(Res.string.signin_email)) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Down) }),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                password, { password = it },
                label = { Text(stringResource(Res.string.signin_password)) },
                singleLine = true,
                visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { if (canSubmit) app.signInWithPassword(email, password) }),
                trailingIcon = {
                    TextButton(onClick = { showPassword = !showPassword }) {
                        Text(stringResource(if (showPassword) Res.string.signin_hide_password else Res.string.signin_show_password))
                    }
                },
                modifier = Modifier.fillMaxWidth(),
            )
            ErrorLine(flow.error, flow.retryAfterSeconds)
            SubmitButton(canSubmit, flow.busy, Res.string.signin_button) { app.signInWithPassword(email, password) }
        } else {
            Text(stringResource(if (useBackup) Res.string.signin_backup_hint else Res.string.signin_code_hint))
            val value = if (useBackup) backupCode else code
            val canSubmit = !flow.busy && (if (useBackup) backupCode.isNotBlank() else code.length == 6)
            fun submit() { if (useBackup) app.signInWithCode(null, backupCode) else app.signInWithCode(code, null) }
            OutlinedTextField(
                value,
                { v -> if (useBackup) backupCode = v else code = v.filter(Char::isDigit).take(6) },
                label = { Text(stringResource(if (useBackup) Res.string.signin_backup_label else Res.string.signin_code_label)) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = if (useBackup) KeyboardType.Ascii else KeyboardType.NumberPassword, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { if (canSubmit) submit() }),
                modifier = Modifier.fillMaxWidth(),
            )
            ErrorLine(flow.error, flow.retryAfterSeconds)
            SubmitButton(canSubmit, flow.busy, Res.string.signin_verify) { submit() }
            TextButton(onClick = { useBackup = !useBackup }) {
                Text(stringResource(if (useBackup) Res.string.signin_use_code else Res.string.signin_use_backup))
            }
            TextButton(onClick = { code = ""; backupCode = ""; useBackup = false; flow.backToPassword() }) { Text(stringResource(Res.string.back)) }
        }
        OutlinedButton(onClick = { app.changeServer() }, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(Res.string.signin_change_server))
        }
    }
}

@Composable
private fun SubmitButton(enabled: Boolean, busy: Boolean, label: org.jetbrains.compose.resources.StringResource, onClick: () -> Unit) {
    Button(onClick = onClick, enabled = enabled, modifier = Modifier.fillMaxWidth()) {
        if (busy) CircularProgressIndicator(Modifier.padding(end = NexusSpace.sm), strokeWidth = 2.dp)
        Text(stringResource(if (busy) Res.string.signin_signing_in else label))
    }
}

@Composable
private fun ErrorLine(error: SignInError?, retryAfter: Int?) {
    if (error == null) return
    val text = when (error) {
        SignInError.WrongCredentials -> stringResource(Res.string.signin_error_credentials)
        SignInError.WrongCode -> stringResource(Res.string.signin_error_code)
        SignInError.Expired -> stringResource(Res.string.signin_error_expired)
        SignInError.TooMany -> if (retryAfter != null && retryAfter > 0) stringResource(Res.string.signin_error_too_many_wait, retryAfter.toString()) else stringResource(Res.string.signin_error_too_many)
        SignInError.Unreachable -> stringResource(Res.string.signin_error_unreachable)
        SignInError.ServerTooOld -> stringResource(Res.string.signin_error_server_old)
        SignInError.Generic -> stringResource(Res.string.signin_error_generic)
    }
    Text(text, color = MaterialTheme.colorScheme.error, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
}
