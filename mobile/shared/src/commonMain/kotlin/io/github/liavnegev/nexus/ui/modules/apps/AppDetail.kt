package io.github.liavnegev.nexus.ui.modules.apps

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.AppField
import io.github.liavnegev.nexus.data.repo.AppJob
import io.github.liavnegev.nexus.data.repo.AppsRepository
import io.github.liavnegev.nexus.data.repo.FieldValue
import io.github.liavnegev.nexus.data.repo.StoreApp
import io.github.liavnegev.nexus.data.repo.appAddress
import io.github.liavnegev.nexus.data.repo.defaultFieldValues
import io.github.liavnegev.nexus.data.repo.installFormValid
import io.github.liavnegev.nexus.data.repo.isInstalled
import io.github.liavnegev.nexus.data.repo.isJobActive
import io.github.liavnegev.nexus.data.repo.parsePort
import io.github.liavnegev.nexus.data.repo.toJson
import io.github.liavnegev.nexus.data.repo.uninstallNameOk
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LabelValueRow
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.NexusCard
import io.github.liavnegev.nexus.ui.modules.shared.ErrorLine
import io.github.liavnegev.nexus.ui.modules.shared.MutedText
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

/** Server `{error}` code -> the sentence the web page shows. */
private fun errorRes(code: String?): StringResource = when (code) {
    "wrong_password" -> Res.string.apps_err_wrong_password
    "too_many_attempts", "locked" -> Res.string.apps_err_too_many
    "invalid_fields" -> Res.string.apps_err_invalid_fields
    "invalid_port" -> Res.string.apps_err_invalid_port
    "already_installed" -> Res.string.apps_err_already_installed
    "busy" -> Res.string.apps_err_busy
    "not_installed" -> Res.string.apps_err_not_installed
    "name_mismatch" -> Res.string.apps_err_name_mismatch
    "network" -> Res.string.apps_err_network
    "invalid_body" -> Res.string.apps_err_invalid_body
    "unknown_app" -> Res.string.apps_err_unknown_app
    else -> Res.string.apps_err_failed
}

private fun codeOf(e: Throwable): String = when (e) {
    is ApiException -> e.code ?: "failed"
    else -> "network"
}

/** The web's /apps/[id]: description, job log, manage (open, ports, start/stop/restart/update), install, uninstall. */
@Composable
fun AppDetail(apps: AppsRepository, app: StoreApp, onChanged: () -> Unit) {
    val lang = LocalUiLanguage.current
    val scope = rememberCoroutineScope()
    // The job the overview knows, plus a newer poll of the same job.
    var polled by remember(app.id) { mutableStateOf<AppJob?>(null) }
    var started by remember(app.id) { mutableStateOf<String?>(null) }
    val job = polled?.takeIf { it.id == (app.job?.id ?: started) } ?: app.job
    val active = isJobActive(job)
    val jobId = app.job?.id ?: started
    LaunchedEffect(jobId, active) {
        if (jobId == null || !active) return@LaunchedEffect
        while (true) {
            delay(1_500)
            try {
                val next = apps.job(jobId); polled = next
                if (next.status == "done" || next.status == "failed") { onChanged(); break }
            } catch (e: CancellationException) { throw e } catch (e: Exception) { /* try again on the next tick */ }
        }
    }
    val installed = isInstalled(app)
    val onJobQueued: (String) -> Unit = { id -> started = id; polled = null; onChanged() }

    PageColumn {
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.CenterVertically) {
            AppAvatar(app, 56)
            Column(Modifier.weight(1f)) {
                Text(app.name, style = MaterialTheme.typography.headlineSmall)
                MutedText(app.tagline.pick(lang))
                StateBadge(app)
            }
        }
        NexusCard {
            Text(app.description.pick(lang))
            app.suggestion?.let { Text(it.pick(lang), style = MaterialTheme.typography.bodyMedium, color = nexusPalette().text) }
            if (app.state == "running-elsewhere" && app.install == null) Text(stringResource(Res.string.apps_running_elsewhere_hint), color = nexusPalette().warning, style = MaterialTheme.typography.bodyMedium)
            LabelValueRow(stringResource(Res.string.apps_category), categoryLabel(app.category))
            LabelValueRow(stringResource(Res.string.apps_memory), stringResource(Res.string.apps_memory_value, app.memoryMb))
            if (app.homepage.isNotEmpty()) {
                val uri = LocalUriHandler.current
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    MutedText(stringResource(Res.string.apps_homepage))
                    TextButton(onClick = { uri.openUri(app.homepage) }) { Text(app.homepage.substringAfter("://").substringBefore('/')) }
                }
            }
            app.notes?.let { Text(stringResource(Res.string.apps_first_steps) + ": " + it.pick(lang), style = MaterialTheme.typography.bodyMedium) }
        }
        if (job != null) JobLog(job)
        val busy = active
        if (installed) {
            Manage(apps, app, busy, onJobQueued)
            Uninstall(apps, app, busy, onJobQueued)
        } else {
            Install(apps, app, busy, onJobQueued)
            if (app.install?.status == "failed") Uninstall(apps, app, busy, onJobQueued)
        }
    }
}

@Composable
private fun JobLog(job: AppJob) {
    val p = nexusPalette()
    NexusCard {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(stringResource(Res.string.apps_log, actionLabel(job.action)), style = MaterialTheme.typography.titleSmall)
            Text(
                stringResource(when (job.status) { "done" -> Res.string.apps_job_done; "failed" -> Res.string.apps_job_failed; "running" -> Res.string.apps_job_running; else -> Res.string.apps_job_queued }),
                color = when (job.status) { "failed" -> p.danger; "done" -> p.success; else -> p.warning }, style = MaterialTheme.typography.labelLarge,
            )
        }
        val scroll = rememberScrollState()
        LaunchedEffect(job.log) { scroll.scrollTo(scroll.maxValue) }
        // A log is code: always left to right.
        androidx.compose.runtime.CompositionLocalProvider(androidx.compose.ui.platform.LocalLayoutDirection provides androidx.compose.ui.unit.LayoutDirection.Ltr) {
            Text(
                job.log.ifEmpty { stringResource(Res.string.apps_waiting) },
                style = MaterialTheme.typography.bodySmall.merge(NexusNumbers),
                modifier = Modifier.fillMaxWidth().height(220.dp).verticalScroll(scroll),
            )
        }
        job.error?.let { ErrorLine(it) }
    }
}

@Composable
private fun actionLabel(a: String) = stringResource(
    when (a) {
        "install" -> Res.string.apps_action_install
        "start" -> Res.string.apps_action_start
        "stop" -> Res.string.apps_action_stop
        "restart" -> Res.string.apps_action_restart
        "update" -> Res.string.apps_action_update
        else -> Res.string.apps_action_uninstall
    },
)

@Composable
private fun PasswordField(value: String, onChange: (String) -> Unit, label: String, hint: String? = null) {
    OutlinedTextField(
        value = value, onValueChange = { onChange(it.take(256)) }, label = { Text(label) }, singleLine = true,
        visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        supportingText = hint?.let { { Text(it) } }, modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun Install(apps: AppsRepository, app: StoreApp, busy: Boolean, onQueued: (String) -> Unit) {
    val lang = LocalUiLanguage.current
    val scope = rememberCoroutineScope()
    val values = remember(app.id) { mutableStateMapOf<String, FieldValue>().apply { putAll(defaultFieldValues(app.fields)) } }
    var port by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var sending by remember { mutableStateOf(false) }
    val portResult = parsePort(port)
    val valid = installFormValid(app.fields, values) && portResult.isSuccess && password.isNotEmpty()

    NexusCard(title = stringResource(if (app.install?.status == "failed") Res.string.apps_retry_install else Res.string.apps_install)) {
        app.fields.forEach { f -> FieldInput(f, lang, values[f.key]) { values[f.key] = it } }
        if (app.webPortFixed) MutedText(stringResource(Res.string.apps_port_fixed, app.defaultWebPort))
        else OutlinedTextField(
            value = port, onValueChange = { port = it.filter(Char::isDigit).take(5) }, singleLine = true,
            label = { Text(stringResource(Res.string.apps_port)) }, placeholder = { Text(app.defaultWebPort.toString()) },
            supportingText = { Text(stringResource(Res.string.apps_port_hint)) },
            isError = portResult.isFailure, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth(),
        )
        PasswordField(password, { password = it }, stringResource(Res.string.apps_password), stringResource(Res.string.apps_password_hint))
        error?.let { ErrorLine(stringResource(errorRes(it))) }
        Button(
            enabled = valid && !busy && !sending, modifier = Modifier.fillMaxWidth(),
            onClick = {
                scope.launch {
                    sending = true; error = null
                    try {
                        val id = apps.install(app.id, password, values.mapValues { it.value.toJson() }, portResult.getOrNull())
                        password = ""; onQueued(id)
                    } catch (e: CancellationException) { throw e }
                    catch (e: UnauthorizedException) { }
                    catch (e: Exception) { error = codeOf(e) }
                    finally { sending = false }
                }
            },
        ) { Text(stringResource(Res.string.apps_install)) }
    }
}

@Composable
private fun FieldInput(f: AppField, lang: String, value: FieldValue?, onChange: (FieldValue) -> Unit) {
    val label = f.label.pick(lang)
    when (f.type) {
        "boolean" -> Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox((value as? FieldValue.Flag)?.value == true, { onChange(FieldValue.Flag(it)) })
            Text(label, style = MaterialTheme.typography.bodyMedium)
        }
        "enum" -> Column {
            Text(label, style = MaterialTheme.typography.labelLarge)
            val cur = (value as? FieldValue.Text)?.value.orEmpty()
            f.options.forEach { o ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    androidx.compose.material3.RadioButton(selected = cur == o.value, onClick = { onChange(FieldValue.Text(o.value)) })
                    Text(o.label.pick(lang), style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
        "password" -> PasswordField((value as? FieldValue.Text)?.value.orEmpty(), { onChange(FieldValue.Text(it)) }, label)
        else -> OutlinedTextField(
            value = (value as? FieldValue.Text)?.value.orEmpty(), onValueChange = { onChange(FieldValue.Text(it.take(f.maxLength ?: 64))) },
            label = { Text(label) }, singleLine = true, modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun Manage(apps: AppsRepository, app: StoreApp, busy: Boolean, onQueued: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    val install = app.install!!
    val uri = LocalUriHandler.current
    var error by remember { mutableStateOf<String?>(null) }
    val web = install.ports["web"]
    fun run(action: String) {
        scope.launch {
            error = null
            try { onQueued(apps.action(app.id, action)) }
            catch (e: CancellationException) { throw e }
            catch (e: UnauthorizedException) { }
            catch (e: Exception) { error = codeOf(e) }
        }
    }
    NexusCard(title = stringResource(Res.string.apps_manage)) {
        if (web != null && install.status == "running") {
            Button(onClick = { uri.openUri(appAddress(apps.serverBase, web)) }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(Res.string.apps_open_app)) }
        }
        install.ports.forEach { (name, port) -> LabelValueRow(stringResource(Res.string.apps_port_named, name), port.toString()) }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            if (install.status == "stopped") OutlinedButton({ run("start") }, Modifier.weight(1f), enabled = !busy) { Text(stringResource(Res.string.apps_action_start)) }
            else OutlinedButton({ run("stop") }, Modifier.weight(1f), enabled = !busy) { Text(stringResource(Res.string.apps_action_stop)) }
            OutlinedButton({ run("restart") }, Modifier.weight(1f), enabled = !busy && install.status != "stopped") { Text(stringResource(Res.string.apps_action_restart)) }
        }
        // The one orange action: updating when a newer image waits.
        if (app.updateAvailable) Button({ run("update") }, Modifier.fillMaxWidth(), enabled = !busy) { Text(stringResource(Res.string.apps_update_now)) }
        else OutlinedButton({ run("update") }, Modifier.fillMaxWidth(), enabled = !busy) { Text(stringResource(Res.string.apps_action_update)) }
        MutedText(stringResource(if (app.updateAvailable) Res.string.apps_update_waiting else Res.string.apps_update_hint))
        error?.let { ErrorLine(stringResource(errorRes(it))) }
    }
}

@Composable
private fun Uninstall(apps: AppsRepository, app: StoreApp, busy: Boolean, onQueued: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var deleteData by remember { mutableStateOf(false) }
    var confirmName by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var sending by remember { mutableStateOf(false) }
    val nameOk = uninstallNameOk(deleteData, confirmName, app.name)
    NexusCard(title = stringResource(Res.string.apps_uninstall)) {
        MutedText(stringResource(Res.string.apps_uninstall_hint))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(deleteData, { deleteData = it })
            Text(stringResource(Res.string.apps_delete_data), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        }
        if (deleteData) OutlinedTextField(
            value = confirmName, onValueChange = { confirmName = it }, singleLine = true,
            label = { Text(stringResource(Res.string.apps_type_name, app.name)) }, modifier = Modifier.fillMaxWidth(),
        )
        PasswordField(password, { password = it }, stringResource(Res.string.apps_password))
        error?.let { ErrorLine(stringResource(errorRes(it))) }
        OutlinedButton(
            enabled = password.isNotEmpty() && nameOk && !busy && !sending, modifier = Modifier.fillMaxWidth(),
            onClick = {
                scope.launch {
                    sending = true; error = null
                    try { val id = apps.uninstall(app.id, password, deleteData, if (deleteData) confirmName else null); password = ""; onQueued(id) }
                    catch (e: CancellationException) { throw e }
                    catch (e: UnauthorizedException) { }
                    catch (e: Exception) { error = codeOf(e) }
                    finally { sending = false }
                }
            },
        ) { Text(stringResource(if (deleteData) Res.string.apps_uninstall_delete else Res.string.apps_uninstall), color = nexusPalette().danger) }
    }
}
