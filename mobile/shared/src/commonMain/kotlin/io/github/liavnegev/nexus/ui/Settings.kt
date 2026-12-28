package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import io.github.liavnegev.nexus.data.isolateLtr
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
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.NxSegmented
import io.github.liavnegev.nexus.ui.kit.NxTextField
import io.github.liavnegev.nexus.ui.kit.SectionHeader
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

    Column(Modifier.fillMaxSize()) {
        PageTopBar(stringResource(Res.string.settings_title), onBack = if (app.backStack.size > 2) ({ app.back() }) else null, titleModifier = Modifier.refreshAction(app))
        PullRefresh(app, Modifier.weight(1f)) {
        OnAppRefresh { me?.refresh(); app.recheckServers() }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.lg)) {
            if (repo != null && me != null && user != null) {
                SectionHeader(stringResource(Res.string.settings_section_account))
                ProfileCard(app, user.name, user.username)
                EmailCard(app, user.email) { me.refresh() }
                PasswordCard(app)
            }

            SectionHeader(stringResource(Res.string.settings_section_display))
            SettingsCard(title = stringResource(Res.string.settings_language)) {
                NxSegmented(
                    listOf(
                        LanguageChoice.System to stringResource(Res.string.lang_system),
                        LanguageChoice.Hebrew to stringResource(Res.string.lang_he),
                        LanguageChoice.English to stringResource(Res.string.lang_en),
                    ),
                    app.language, { app.chooseLanguage(it) },
                )
            }
            SettingsCard(title = stringResource(Res.string.settings_theme)) {
                NxSegmented(
                    listOf(
                        ThemeChoice.System to stringResource(Res.string.theme_system),
                        ThemeChoice.Light to stringResource(Res.string.theme_light),
                        ThemeChoice.Dark to stringResource(Res.string.theme_dark),
                    ),
                    app.themeChoice, { app.chooseTheme(it) },
                )
            }
            if (repo != null && user != null) DisplayCard(app)

            // An older server has neither page (404).
            app.navBar?.takeIf { it.supported != false && it.value != null }?.let {
                SectionHeader(stringResource(Res.string.pref_section))
                LinkCard(Lucide.GripVertical, stringResource(Res.string.navbar_title), stringResource(Res.string.navbar_summary)) { app.navigate(io.github.liavnegev.nexus.Screen.BottomBarSettings) }
                LinkCard(Lucide.Bell, stringResource(Res.string.module_notifications), stringResource(Res.string.notifset_summary)) { app.navigate(io.github.liavnegev.nexus.Screen.NotificationSettings) }
            }

            if (repo != null && app.isAdmin) {
                SectionHeader(stringResource(Res.string.settings_section_registration))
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
            SettingsCard(title = stringResource(Res.string.settings_server)) {
                app.userName?.let { MutedText(stringResource(Res.string.settings_signed_in_as, it)) }
                NxButton(stringResource(Res.string.settings_change_server), onClick = { app.changeServer() }, variant = NxButtonVariant.Outline)
            }
            // Not the orange main-action style: signing out is not what this screen is for.
            NxButton(stringResource(Res.string.settings_sign_out), onClick = { app.signOut() }, variant = NxButtonVariant.Outline, fullWidth = true)
            MutedText(stringResource(Res.string.settings_version, versionName))
        }
        }
    }
}

// ------------------------------------------------------------------ server addresses (ADR-025 point 3)

@Composable
private fun ServersCard(app: AppController) {
    val conn = app.connection
    val p = nexusPalette()
    var text by remember { mutableStateOf("") }
    SettingsCard(title = stringResource(Res.string.settings_servers_title)) {
        MutedText(stringResource(Res.string.settings_servers_hint))
        conn.origins.forEach { origin ->
            val active = origin == conn.activeOrigin && conn.reachable[origin] != false
            val state = conn.reachable[origin]
            // The text carries the meaning; the LED is only a hint, so colour is never the sole signal.
            val led = when {
                active -> p.accent
                state == true -> p.success
                state == false -> p.danger
                else -> p.muted
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                Box(Modifier.size(10.dp).background(led, CircleShape))
                Column(Modifier.weight(1f)) {
                    Text(isolateLtr(origin), style = MaterialTheme.typography.bodyMedium)
                    Text(
                        stringResource(
                            when {
                                active -> Res.string.settings_servers_active
                                state == true -> Res.string.settings_servers_reachable
                                state == false -> Res.string.settings_servers_unreachable
                                else -> Res.string.settings_servers_unknown
                            },
                        ),
                        style = MaterialTheme.typography.bodySmall, color = p.muted,
                    )
                }
                if (conn.origins.size > 1) NxIconButton(Lucide.Trash2, stringResource(Res.string.settings_servers_remove), onClick = { app.removeServer(origin) }, tint = p.danger)
            }
        }
        NxTextField(
            text, { text = it; app.clearAddressError() },
            label = stringResource(Res.string.settings_servers_add_label),
            isError = app.addressError != null,
            supportingText = app.addressError?.let { stringResource(setupErrorText(it)) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { if (!app.addressBusy && text.isNotBlank()) { app.addServer(text) } }),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            NxButton(
                stringResource(if (app.addressBusy) Res.string.settings_servers_adding else Res.string.settings_servers_add),
                onClick = { app.addServer(text); text = "" }, enabled = !app.addressBusy && text.isNotBlank(),
            )
            NxButton(
                stringResource(if (conn.probing) Res.string.settings_servers_checking else Res.string.settings_servers_recheck),
                onClick = { app.recheckServers() }, variant = NxButtonVariant.Outline, enabled = !conn.probing,
            )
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
    SettingsCard(title = stringResource(Res.string.settings_profile_title)) {
        NxTextField(name, { name = it }, label = stringResource(Res.string.settings_profile_name))
        NxTextField(
            username, { username = it.lowercase() },
            label = stringResource(Res.string.settings_profile_username),
            placeholder = stringResource(Res.string.settings_profile_username_placeholder),
            supportingText = stringResource(Res.string.settings_profile_username_hint),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii),
        )
        NoteLine(note)
        NxButton(
            enabled = !busy && name.isNotBlank(),
            onClick = {
                val u = username.trim().ifEmpty { null }
                if (u != null && !USERNAME_PATTERN.matches(u)) { note = Note(Res.string.settings_profile_invalid, true); return@NxButton }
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
            text = stringResource(if (busy) Res.string.settings_saving else Res.string.settings_save),
        )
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
    SettingsCard(title = stringResource(Res.string.settings_email_title)) {
        MutedText(stringResource(Res.string.settings_email_current, currentEmail))
        NxTextField(email, { email = it }, label = stringResource(Res.string.settings_email_new), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
        PasswordField(password, { password = it }, stringResource(Res.string.settings_email_password))
        NoteLine(note)
        NxButton(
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
            text = stringResource(if (busy) Res.string.settings_working else Res.string.settings_email_submit),
        )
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
    SettingsCard(title = stringResource(Res.string.settings_password_title)) {
        PasswordField(current, { current = it }, stringResource(Res.string.settings_password_current))
        PasswordField(next, { next = it }, stringResource(Res.string.settings_password_new), stringResource(Res.string.settings_password_hint))
        PasswordField(confirm, { confirm = it }, stringResource(Res.string.settings_password_confirm))
        Muted(stringResource(Res.string.settings_password_signs_out))
        NoteLine(note)
        NxButton(
            enabled = !busy && current.isNotEmpty() && next.isNotEmpty() && confirm.isNotEmpty(),
            onClick = {
                if (next != confirm) { note = Note(Res.string.settings_password_mismatch, true); return@NxButton }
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
            text = stringResource(if (busy) Res.string.settings_working else Res.string.settings_password_submit),
        )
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
    SettingsCard(title = stringResource(Res.string.settings_time_format)) {
        NxSegmented(
            listOf(TimeFormat._24H to stringResource(Res.string.settings_time_24), TimeFormat._12H to stringResource(Res.string.settings_time_12)),
            prefs.timeFormat, { save(MeUpdate(timeFormat = it)) },
        )
    }
    SettingsCard(title = stringResource(Res.string.settings_date_format)) {
        NxSegmented(
            listOf(
                DateFormat.DMY to stringResource(Res.string.settings_date_dmy),
                DateFormat.MDY to stringResource(Res.string.settings_date_mdy),
                DateFormat.YMD to stringResource(Res.string.settings_date_ymd),
            ),
            prefs.dateFormat, { save(MeUpdate(dateFormat = it)) },
        )
    }
    SettingsCard(title = stringResource(Res.string.settings_week_start)) {
        NxSegmented(
            listOf(WeekStart.SUNDAY to stringResource(Res.string.settings_sunday), WeekStart.MONDAY to stringResource(Res.string.settings_monday)),
            prefs.weekStart, { save(MeUpdate(weekStart = it)) },
        )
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
    OnAppRefresh { settings.refresh() }
    var note by remember { mutableStateOf<Note?>(null) }
    var busy by remember { mutableStateOf(false) }
    val mode = settings.data?.registration?.mode
    SettingsCard {
        Muted(stringResource(Res.string.settings_registration_intro))
        if (mode == null) {
            if (settings.failed) NoteLine(Note(Res.string.settings_registration_failed, true))
            return@SettingsCard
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
        if (mode == RegistrationMode.OPEN) Text(stringResource(Res.string.settings_registration_open_warning), style = MaterialTheme.typography.bodySmall, color = nexusPalette().warning)
        NoteLine(note)
        Muted(stringResource(Res.string.settings_registration_invites_on_web))
    }
}

// ------------------------------------------------------------------ pieces

/** A card that opens a page of its own. */
@Composable
private fun LinkCard(icon: ImageVector, title: String, description: String, onClick: () -> Unit) {
    val p = nexusPalette()
    NxCard(onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            Icon(icon, contentDescription = null, tint = p.muted, modifier = Modifier.size(20.dp))
            Column(Modifier.weight(1f)) {
                Text(title, style = NexusType.cardTitle(title), color = p.text)
                MutedText(description)
            }
            val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
            Icon(if (rtl) Lucide.ChevronLeft else Lucide.ChevronRight, contentDescription = null, tint = p.muted, modifier = Modifier.size(20.dp))
        }
    }
}

/** A settings section card: the web card with its title in the card-title style. */
@Composable
fun SettingsCard(title: String? = null, content: @Composable ColumnScope.() -> Unit) {
    NxCard(Modifier.fillMaxWidth()) {
        if (title != null) Text(title, style = NexusType.cardTitle(title), color = nexusPalette().text)
        content()
    }
}

@Composable
private fun Muted(text: String) = MutedText(text)

@Composable
private fun PasswordField(value: String, onChange: (String) -> Unit, label: String, hint: String? = null) {
    NxTextField(
        value, onChange,
        label = label,
        supportingText = hint,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
    )
}

@Composable
private fun NoteLine(note: Note?) {
    if (note == null) return
    val color = if (note.error) nexusPalette().danger else nexusPalette().text
    Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
        Text(note.arg?.let { stringResource(note.text, it) } ?: stringResource(note.text), color = color, style = MaterialTheme.typography.bodyMedium)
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
            Text(label, style = MaterialTheme.typography.bodyMedium)
            description?.let { Muted(it) }
        }
    }
}
