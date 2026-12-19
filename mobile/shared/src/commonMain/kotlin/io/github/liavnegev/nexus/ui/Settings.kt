@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.api.models.DateFormat
import io.github.liavnegev.nexus.api.models.EmailChangeResult
import io.github.liavnegev.nexus.api.models.MeUpdate
import io.github.liavnegev.nexus.api.models.RegistrationMode
import io.github.liavnegev.nexus.api.models.TimeFormat
import io.github.liavnegev.nexus.api.models.WeekStart
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.LanguageChoice
import io.github.liavnegev.nexus.data.ThemeChoice
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

/*
 * Settings (ADR-021), the same sections as the web panel's Settings page: Account, Display and,
 * for admins only, Registration. Everything except language and theme is stored on the server,
 * so a change here also shows in the web panel. Language and theme stay a choice of this phone.
 * Invite links, two-step sign-in and Google linking are managed in the web panel.
 */

/** The server's username rule (contracts/openapi.yaml, Username), checked here first to answer at once. */
val USERNAME_PATTERN = Regex("^[a-z0-9](?:[a-z0-9._-]{1,30})[a-z0-9]$")

/** A form's answer line: neutral or an error. Read out by screen readers when it changes. */
private data class Note(val text: StringResource, val error: Boolean, val arg: String? = null, val extra: List<StringResource> = emptyList())

@Composable
fun SettingsScreen(
    app: AppController,
    versionName: String,
    updates: io.github.liavnegev.nexus.update.UpdateController? = null,
    onAutoUpdatesOn: () -> Unit = {},
) {
    val repo = app.repository
    val scope = rememberCoroutineScope()
    val me = remember(repo) { repo?.let { r -> RemoteState(scope) { r.me() } } }
    LaunchedEffect(me) { me?.refresh() }
    LaunchedEffect(me?.data) { me?.data?.let { app.applyMe(it) } }
    val user = me?.data?.user

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(Res.string.settings_title)) },
                navigationIcon = { TextButton(onClick = { app.back() }) { Text(stringResource(Res.string.back)) } },
            )
        },
    ) { pad ->
        Column(Modifier.padding(pad).verticalScroll(rememberScrollState()).padding(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.lg)) {
            if (repo != null && me != null && user != null) {
                Section(stringResource(Res.string.settings_section_account))
                ProfileCard(app, user.name, user.username)
                EmailCard(app, user.email) { me.refresh() }
                PasswordCard(app)
            }

            Section(stringResource(Res.string.settings_section_display))
            NexusCard(title = stringResource(Res.string.settings_language)) {
                Column(Modifier.selectableGroup()) {
                    ChoiceRow(app.language == LanguageChoice.System, stringResource(Res.string.lang_system)) { app.chooseLanguage(LanguageChoice.System) }
                    ChoiceRow(app.language == LanguageChoice.Hebrew, stringResource(Res.string.lang_he)) { app.chooseLanguage(LanguageChoice.Hebrew) }
                    ChoiceRow(app.language == LanguageChoice.English, stringResource(Res.string.lang_en)) { app.chooseLanguage(LanguageChoice.English) }
                }
            }
            NexusCard(title = stringResource(Res.string.settings_theme)) {
                Column(Modifier.selectableGroup()) {
                    ChoiceRow(app.themeChoice == ThemeChoice.System, stringResource(Res.string.theme_system)) { app.chooseTheme(ThemeChoice.System) }
                    ChoiceRow(app.themeChoice == ThemeChoice.Light, stringResource(Res.string.theme_light)) { app.chooseTheme(ThemeChoice.Light) }
                    ChoiceRow(app.themeChoice == ThemeChoice.Dark, stringResource(Res.string.theme_dark)) { app.chooseTheme(ThemeChoice.Dark) }
                }
            }
            if (repo != null && user != null) DisplayCard(app)

            if (repo != null && app.isAdmin) {
                Section(stringResource(Res.string.settings_section_registration))
                RegistrationCard(app)
            }

            ServersCard(app)
            updates?.let { u ->
                io.github.liavnegev.nexus.update.UpdatesSection(
                    state = u.state,
                    onCheck = u::check,
                    onInstall = u::install,
                    onToggleAuto = { on -> u.setAutoCheck(on); if (on) onAutoUpdatesOn() },
                )
            }
            NexusCard(title = stringResource(Res.string.settings_server)) {
                app.userName?.let { Text(stringResource(Res.string.settings_signed_in_as, it), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                OutlinedButton(onClick = { app.changeServer() }) { Text(stringResource(Res.string.settings_change_server)) }
            }
            // Not the orange main-action style: signing out is not what this screen is for.
            OutlinedButton(onClick = { app.signOut() }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(Res.string.settings_sign_out)) }
            Text(stringResource(Res.string.settings_version, versionName), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

// ------------------------------------------------------------------ server addresses (ADR-025 point 3)

@Composable
private fun ServersCard(app: AppController) {
    val conn = app.connection
    var text by remember { mutableStateOf("") }
    NexusCard(title = stringResource(Res.string.settings_servers_title)) {
        Text(stringResource(Res.string.settings_servers_hint), color = MaterialTheme.colorScheme.onSurfaceVariant)
        conn.origins.forEach { origin ->
            val active = origin == conn.activeOrigin && conn.reachable[origin] != false
            val state = conn.reachable[origin]
            // The text carries the meaning; the LED is only a hint, so colour is never the sole signal.
            val led = when {
                active -> MaterialTheme.colorScheme.primary
                state == true -> MaterialTheme.colorScheme.onSurfaceVariant
                state == false -> MaterialTheme.colorScheme.error
                else -> MaterialTheme.colorScheme.outline
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                Box(Modifier.size(10.dp).background(led, CircleShape))
                Column(Modifier.weight(1f)) {
                    Text(origin)
                    Text(
                        stringResource(
                            when {
                                active -> Res.string.settings_servers_active
                                state == true -> Res.string.settings_servers_reachable
                                state == false -> Res.string.settings_servers_unreachable
                                else -> Res.string.settings_servers_unknown
                            },
                        ),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (conn.origins.size > 1) TextButton(onClick = { app.removeServer(origin) }) { Text(stringResource(Res.string.settings_servers_remove)) }
            }
        }
        OutlinedTextField(
            text, { text = it; app.clearAddressError() },
            label = { Text(stringResource(Res.string.settings_servers_add_label)) },
            singleLine = true,
            isError = app.addressError != null,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { if (!app.addressBusy && text.isNotBlank()) { app.addServer(text) } }),
            modifier = Modifier.fillMaxWidth(),
        )
        app.addressError?.let { Text(stringResource(setupErrorText(it)), color = MaterialTheme.colorScheme.error) }
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            Button(enabled = !app.addressBusy && text.isNotBlank(), onClick = { app.addServer(text); text = "" }) {
                Text(stringResource(if (app.addressBusy) Res.string.settings_servers_adding else Res.string.settings_servers_add))
            }
            OutlinedButton(enabled = !conn.probing, onClick = { app.recheckServers() }) {
                Text(stringResource(if (conn.probing) Res.string.settings_servers_checking else Res.string.settings_servers_recheck))
            }
        }
    }
}

// ------------------------------------------------------------------ account

@Composable
private fun ProfileCard(app: AppController, currentName: String, currentUsername: String?) {
    val repo = app.repository ?: return
    val scope = rememberCoroutineScope()
    var name by remember(currentName) { mutableStateOf(currentName) }
    var username by remember(currentUsername) { mutableStateOf(currentUsername.orEmpty()) }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<Note?>(null) }
    NexusCard(title = stringResource(Res.string.settings_profile_title)) {
        OutlinedTextField(name, { name = it }, label = { Text(stringResource(Res.string.settings_profile_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(
            username, { username = it.lowercase() },
            label = { Text(stringResource(Res.string.settings_profile_username)) },
            placeholder = { Text(stringResource(Res.string.settings_profile_username_placeholder)) },
            supportingText = { Text(stringResource(Res.string.settings_profile_username_hint)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii),
            modifier = Modifier.fillMaxWidth(),
        )
        NoteLine(note)
        Button(
            enabled = !busy && name.isNotBlank(),
            onClick = {
                val u = username.trim().ifEmpty { null }
                if (u != null && !USERNAME_PATTERN.matches(u)) { note = Note(Res.string.settings_profile_invalid, true); return@Button }
                busy = true; note = null
                scope.launch {
                    note = try {
                        app.applyMe(repo.updateProfile(name.trim(), u))
                        Note(Res.string.settings_profile_saved, false)
                    } catch (e: CancellationException) { throw e } catch (e: UnauthorizedException) { null } catch (e: ApiException) {
                        when (e.status) { 409 -> Note(Res.string.settings_profile_taken, true); 400 -> Note(Res.string.settings_profile_invalid, true); else -> Note(Res.string.settings_profile_failed, true) }
                    } catch (e: Exception) { Note(Res.string.settings_profile_failed, true) }
                    busy = false
                }
            },
        ) { Text(stringResource(if (busy) Res.string.settings_saving else Res.string.settings_save)) }
    }
}

@Composable
private fun EmailCard(app: AppController, currentEmail: String, onChanged: () -> Unit) {
    val repo = app.repository ?: return
    val scope = rememberCoroutineScope()
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<Note?>(null) }
    NexusCard(title = stringResource(Res.string.settings_email_title)) {
        Text(stringResource(Res.string.settings_email_current, currentEmail), color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(email, { email = it }, label = { Text(stringResource(Res.string.settings_email_new)) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
        PasswordField(password, { password = it }, stringResource(Res.string.settings_email_password))
        NoteLine(note)
        Button(
            enabled = !busy && email.isNotBlank() && password.isNotEmpty(),
            onClick = {
                busy = true; note = null
                scope.launch {
                    note = try {
                        val r = repo.changeEmail(email.trim(), password)
                        password = ""; email = ""
                        // Show the new address at once (when it changed without a confirmation link).
                        onChanged()
                        if (r.status == EmailChangeResult.Status.CHANGED) Note(Res.string.settings_email_changed, false)
                        else Note(Res.string.settings_email_sent, false, r.email)
                    } catch (e: CancellationException) { throw e } catch (e: UnauthorizedException) { null } catch (e: ApiException) {
                        when (e.status) {
                            403 -> Note(Res.string.settings_email_wrong_password, true)
                            409 -> Note(Res.string.settings_email_taken, true)
                            429 -> Note(Res.string.settings_too_many, true)
                            400 -> Note(Res.string.settings_email_invalid, true)
                            else -> Note(Res.string.settings_email_failed, true)
                        }
                    } catch (e: Exception) { Note(Res.string.settings_email_failed, true) }
                    busy = false
                }
            },
        ) { Text(stringResource(if (busy) Res.string.settings_working else Res.string.settings_email_submit)) }
    }
}

@Composable
private fun PasswordCard(app: AppController) {
    val repo = app.repository ?: return
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<Note?>(null) }
    NexusCard(title = stringResource(Res.string.settings_password_title)) {
        PasswordField(current, { current = it }, stringResource(Res.string.settings_password_current))
        PasswordField(next, { next = it }, stringResource(Res.string.settings_password_new), stringResource(Res.string.settings_password_hint))
        PasswordField(confirm, { confirm = it }, stringResource(Res.string.settings_password_confirm))
        Muted(stringResource(Res.string.settings_password_signs_out))
        NoteLine(note)
        Button(
            enabled = !busy && current.isNotEmpty() && next.isNotEmpty() && confirm.isNotEmpty(),
            onClick = {
                if (next != confirm) { note = Note(Res.string.settings_password_mismatch, true); return@Button }
                busy = true; note = null
                scope.launch {
                    note = try {
                        repo.changePassword(current, next)?.let { app.replaceToken(it) }
                        current = ""; next = ""; confirm = ""
                        Note(Res.string.settings_password_changed, false)
                    } catch (e: CancellationException) { throw e } catch (e: UnauthorizedException) { null } catch (e: ApiException) {
                        when {
                            e.status == 403 -> Note(Res.string.settings_password_wrong, true)
                            e.status == 429 -> Note(Res.string.settings_too_many, true)
                            e.status == 400 && e.code == "weak_password" -> Note(Res.string.settings_password_weak, true, extra = e.reasons.mapNotNull { weakReason(it) })
                            else -> Note(Res.string.settings_password_failed, true)
                        }
                    } catch (e: Exception) { Note(Res.string.settings_password_failed, true) }
                    busy = false
                }
            },
        ) { Text(stringResource(if (busy) Res.string.settings_working else Res.string.settings_password_submit)) }
    }
}

private fun weakReason(code: String): StringResource? = when (code) {
    "too_short" -> Res.string.settings_password_reason_too_short
    "too_long" -> Res.string.settings_password_reason_too_long
    "too_simple" -> Res.string.settings_password_reason_too_simple
    "common" -> Res.string.settings_password_reason_common
    "contains_personal" -> Res.string.settings_password_reason_personal
    else -> null
}

// ------------------------------------------------------------------ display

/** Time format, numeric date order and first day of the week: saved on the server at once. */
@Composable
private fun DisplayCard(app: AppController) {
    val repo = app.repository ?: return
    val scope = rememberCoroutineScope()
    val prefs = app.displayPrefs
    var failed by remember { mutableStateOf(false) }
    fun save(update: MeUpdate) {
        failed = false
        scope.launch {
            try { app.applyMe(repo.updateDisplay(update)) }
            catch (e: CancellationException) { throw e }
            catch (e: UnauthorizedException) { }
            catch (e: Exception) { failed = true }
        }
    }
    NexusCard(title = stringResource(Res.string.settings_time_format)) {
        Column(Modifier.selectableGroup()) {
            ChoiceRow(prefs.timeFormat == TimeFormat._24H, stringResource(Res.string.settings_time_24)) { save(MeUpdate(timeFormat = TimeFormat._24H)) }
            ChoiceRow(prefs.timeFormat == TimeFormat._12H, stringResource(Res.string.settings_time_12)) { save(MeUpdate(timeFormat = TimeFormat._12H)) }
        }
    }
    NexusCard(title = stringResource(Res.string.settings_date_format)) {
        Column(Modifier.selectableGroup()) {
            ChoiceRow(prefs.dateFormat == DateFormat.DMY, stringResource(Res.string.settings_date_dmy)) { save(MeUpdate(dateFormat = DateFormat.DMY)) }
            ChoiceRow(prefs.dateFormat == DateFormat.MDY, stringResource(Res.string.settings_date_mdy)) { save(MeUpdate(dateFormat = DateFormat.MDY)) }
            ChoiceRow(prefs.dateFormat == DateFormat.YMD, stringResource(Res.string.settings_date_ymd)) { save(MeUpdate(dateFormat = DateFormat.YMD)) }
        }
    }
    NexusCard(title = stringResource(Res.string.settings_week_start)) {
        Column(Modifier.selectableGroup()) {
            ChoiceRow(prefs.weekStart == WeekStart.SUNDAY, stringResource(Res.string.settings_sunday)) { save(MeUpdate(weekStart = WeekStart.SUNDAY)) }
            ChoiceRow(prefs.weekStart == WeekStart.MONDAY, stringResource(Res.string.settings_monday)) { save(MeUpdate(weekStart = WeekStart.MONDAY)) }
        }
    }
    if (failed) NoteLine(Note(Res.string.settings_display_failed, true))
}

// ------------------------------------------------------------------ registration (admin)

/** Shown only to admins; the server checks the role again and answers 404 to anyone else. */
@Composable
private fun RegistrationCard(app: AppController) {
    val repo = app.repository ?: return
    val scope = rememberCoroutineScope()
    val settings = remember(repo) { RemoteState(scope) { io.github.liavnegev.nexus.data.Loaded(repo.adminSettings()) } }
    LaunchedEffect(settings) { settings.refresh() }
    var note by remember { mutableStateOf<Note?>(null) }
    var busy by remember { mutableStateOf(false) }
    val mode = settings.data?.registration?.mode
    NexusCard {
        Muted(stringResource(Res.string.settings_registration_intro))
        if (mode == null) {
            if (settings.failed) NoteLine(Note(Res.string.settings_registration_failed, true))
            return@NexusCard
        }
        fun choose(m: RegistrationMode) {
            if (busy || m == mode) return
            busy = true; note = null
            scope.launch {
                note = try { repo.setRegistrationMode(m); settings.refresh(); Note(Res.string.settings_registration_saved, false) }
                catch (e: CancellationException) { throw e }
                catch (e: UnauthorizedException) { null }
                catch (e: Exception) { Note(Res.string.settings_registration_failed, true) }
                busy = false
            }
        }
        Column(Modifier.selectableGroup()) {
            ChoiceRow(mode == RegistrationMode.OPEN, stringResource(Res.string.settings_registration_open), stringResource(Res.string.settings_registration_open_desc)) { choose(RegistrationMode.OPEN) }
            ChoiceRow(mode == RegistrationMode.INVITE_ONLY, stringResource(Res.string.settings_registration_invite_only), stringResource(Res.string.settings_registration_invite_only_desc)) { choose(RegistrationMode.INVITE_ONLY) }
            ChoiceRow(mode == RegistrationMode.CLOSED, stringResource(Res.string.settings_registration_closed), stringResource(Res.string.settings_registration_closed_desc)) { choose(RegistrationMode.CLOSED) }
        }
        if (mode == RegistrationMode.OPEN) Text(stringResource(Res.string.settings_registration_open_warning), color = MaterialTheme.colorScheme.tertiary)
        NoteLine(note)
        Muted(stringResource(Res.string.settings_registration_invites_on_web))
    }
}

// ------------------------------------------------------------------ pieces

@Composable
private fun Section(text: String) {
    Text(text, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = NexusSpace.sm))
}

@Composable
private fun Muted(text: String) = Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun PasswordField(value: String, onChange: (String) -> Unit, label: String, hint: String? = null) {
    OutlinedTextField(
        value, onChange,
        label = { Text(label) },
        supportingText = hint?.let { { Text(it) } },
        singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun NoteLine(note: Note?) {
    if (note == null) return
    val color = if (note.error) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
    Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
        Text(note.arg?.let { stringResource(note.text, it) } ?: stringResource(note.text), color = color)
        note.extra.forEach { Text("• " + stringResource(it), color = color, style = MaterialTheme.typography.bodySmall) }
    }
}

@Composable
fun ChoiceRow(selected: Boolean, label: String, description: String? = null, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().selectable(selected = selected, onClick = onClick, role = Role.RadioButton).padding(vertical = NexusSpace.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(selected = selected, onClick = null)
        Column(Modifier.padding(start = NexusSpace.md)) {
            Text(label)
            description?.let { Muted(it) }
        }
    }
}
