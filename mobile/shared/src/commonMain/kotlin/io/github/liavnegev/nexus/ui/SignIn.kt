package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.auth.SignInError
import io.github.liavnegev.nexus.auth.SignInStep
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.NxTextField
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

    val p = nexusPalette()
    AuthFrame {
        val title = stringResource(if (flow.step == SignInStep.Code) Res.string.signin_code_title else Res.string.signin_title)
        Text(title, style = NexusType.cardTitle(title), color = p.text)
        // Which server this signs in to; the web has no such line, but a phone can switch servers.
        MutedText(app.serverUrl.orEmpty())

        if (flow.step == SignInStep.Password) {
            MutedText(stringResource(Res.string.signin_hint))
            val canSubmit = !flow.busy && email.isNotBlank() && password.isNotEmpty()
            NxTextField(
                email, { email = it },
                label = stringResource(Res.string.signin_email),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Down) }),
            )
            NxTextField(
                password, { password = it },
                label = stringResource(Res.string.signin_password),
                visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { if (canSubmit) app.signInWithPassword(email, password) }),
                trailingIcon = {
                    NxIconButton(
                        if (showPassword) Lucide.EyeOff else Lucide.Eye,
                        stringResource(if (showPassword) Res.string.signin_hide_password else Res.string.signin_show_password),
                        onClick = { showPassword = !showPassword },
                    )
                },
            )
            ErrorLine(flow.error, flow.retryAfterSeconds)
            SubmitButton(canSubmit, flow.busy, Res.string.signin_button) { app.signInWithPassword(email, password) }
        } else {
            MutedText(stringResource(if (useBackup) Res.string.signin_backup_hint else Res.string.signin_code_hint))
            val value = if (useBackup) backupCode else code
            val canSubmit = !flow.busy && (if (useBackup) backupCode.isNotBlank() else code.length == 6)
            fun submit() { if (useBackup) app.signInWithCode(null, backupCode) else app.signInWithCode(code, null) }
            NxTextField(
                value,
                { v -> if (useBackup) backupCode = v else code = v.filter(Char::isDigit).take(6) },
                label = stringResource(if (useBackup) Res.string.signin_backup_label else Res.string.signin_code_label),
                keyboardOptions = KeyboardOptions(keyboardType = if (useBackup) KeyboardType.Ascii else KeyboardType.NumberPassword, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { if (canSubmit) submit() }),
            )
            ErrorLine(flow.error, flow.retryAfterSeconds)
            SubmitButton(canSubmit, flow.busy, Res.string.signin_verify) { submit() }
            NxButton(
                stringResource(if (useBackup) Res.string.signin_use_code else Res.string.signin_use_backup),
                onClick = { useBackup = !useBackup }, variant = NxButtonVariant.Ghost, fullWidth = true,
            )
            NxButton(
                stringResource(Res.string.back),
                onClick = { code = ""; backupCode = ""; useBackup = false; flow.backToPassword() },
                variant = NxButtonVariant.Ghost, fullWidth = true,
            )
        }
        NxButton(stringResource(Res.string.signin_change_server), onClick = { app.changeServer() }, variant = NxButtonVariant.Outline, fullWidth = true)
    }
}

@Composable
private fun SubmitButton(enabled: Boolean, busy: Boolean, label: org.jetbrains.compose.resources.StringResource, onClick: () -> Unit) {
    NxButton(stringResource(if (busy) Res.string.signin_signing_in else label), onClick = onClick, enabled = enabled, fullWidth = true)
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
    Text(text, color = nexusPalette().danger, style = MaterialTheme.typography.bodySmall, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
}
