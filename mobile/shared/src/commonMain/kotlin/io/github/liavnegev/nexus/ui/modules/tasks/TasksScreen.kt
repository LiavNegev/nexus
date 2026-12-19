@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.tasks

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.api.models.Task
import io.github.liavnegev.nexus.api.models.TaskList
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.repo.TasksRepository
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.loading
import io.github.liavnegev.nexus.resources.m1_cancel
import io.github.liavnegev.nexus.resources.m1_save
import io.github.liavnegev.nexus.resources.module_tasks
import io.github.liavnegev.nexus.resources.tasks_add
import io.github.liavnegev.nexus.resources.tasks_add_placeholder
import io.github.liavnegev.nexus.resources.tasks_clear_due
import io.github.liavnegev.nexus.resources.tasks_create_list
import io.github.liavnegev.nexus.resources.tasks_delete
import io.github.liavnegev.nexus.resources.tasks_delete_confirm
import io.github.liavnegev.nexus.resources.tasks_delete_list
import io.github.liavnegev.nexus.resources.tasks_delete_list_confirm
import io.github.liavnegev.nexus.resources.tasks_due
import io.github.liavnegev.nexus.resources.tasks_edit
import io.github.liavnegev.nexus.resources.tasks_edit_task
import io.github.liavnegev.nexus.resources.tasks_err_failed
import io.github.liavnegev.nexus.resources.tasks_err_google_error
import io.github.liavnegev.nexus.resources.tasks_err_invalid_body
import io.github.liavnegev.nexus.resources.tasks_err_network
import io.github.liavnegev.nexus.resources.tasks_err_not_connected
import io.github.liavnegev.nexus.resources.tasks_err_not_found
import io.github.liavnegev.nexus.resources.tasks_err_rate_limited
import io.github.liavnegev.nexus.resources.tasks_err_scope_missing
import io.github.liavnegev.nexus.resources.tasks_err_timeout
import io.github.liavnegev.nexus.resources.tasks_grantee_not_enabled
import io.github.liavnegev.nexus.resources.tasks_link_connect
import io.github.liavnegev.nexus.resources.tasks_link_reconnect
import io.github.liavnegev.nexus.resources.tasks_list_menu
import io.github.liavnegev.nexus.resources.tasks_list_name
import io.github.liavnegev.nexus.resources.tasks_move_down
import io.github.liavnegev.nexus.resources.tasks_move_to_list
import io.github.liavnegev.nexus.resources.tasks_move_to_list_hint
import io.github.liavnegev.nexus.resources.tasks_move_up
import io.github.liavnegev.nexus.resources.tasks_new_list
import io.github.liavnegev.nexus.resources.tasks_no_lists
import io.github.liavnegev.nexus.resources.tasks_no_tasks
import io.github.liavnegev.nexus.resources.tasks_no_due
import io.github.liavnegev.nexus.resources.tasks_notes
import io.github.liavnegev.nexus.resources.tasks_overdue
import io.github.liavnegev.nexus.resources.tasks_rename_list
import io.github.liavnegev.nexus.resources.tasks_row_menu
import io.github.liavnegev.nexus.resources.tasks_show_completed
import io.github.liavnegev.nexus.resources.tasks_stay
import io.github.liavnegev.nexus.resources.tasks_title
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import io.github.liavnegev.nexus.ui.modules.m1.GoogleLinkCard
import io.github.liavnegev.nexus.ui.modules.m1.M1Confirm
import io.github.liavnegev.nexus.ui.modules.m1.M1DatePickerDialog
import io.github.liavnegev.nexus.ui.modules.m1.M1Dropdown
import io.github.liavnegev.nexus.ui.modules.m1.M1ErrorBanner
import io.github.liavnegev.nexus.ui.modules.m1.SharedBanner
import io.github.liavnegev.nexus.ui.modules.m1.rememberM1Access
import kotlinx.coroutines.delay
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Clock

private const val REFRESH_MS = 30_000L

@Composable
private fun errorMessage(code: String): String = stringResource(
    when (code) {
        "not_connected" -> Res.string.tasks_err_not_connected
        "scope_missing" -> Res.string.tasks_err_scope_missing
        "not_found" -> Res.string.tasks_err_not_found
        "google_error" -> Res.string.tasks_err_google_error
        "invalid_body" -> Res.string.tasks_err_invalid_body
        "network" -> Res.string.tasks_err_network
        "timeout" -> Res.string.tasks_err_timeout
        "rate_limited" -> Res.string.tasks_err_rate_limited
        else -> Res.string.tasks_err_failed
    },
)

/** Native Tasks page (ADR-025): Google task lists and their tasks. */
@Composable
fun TasksScreen(ctx: ModuleContext) {
    val scope = rememberCoroutineScope()
    val model = remember(ctx.instanceId) { TasksModel(scope, TasksRepository(ctx.repo!!, ctx.instanceId)) }
    val access = rememberM1Access(ctx)
    LaunchedEffect(model) {
        model.refresh()
        // Shared lists change under other people's hands; Google's answer is cached for ~30 s on the server.
        while (true) {
            delay(REFRESH_MS)
            model.refresh()
        }
    }
    ModuleScaffold(ctx, title = stringResource(Res.string.module_tasks), offlineSinceMs = model.offlineSinceMs) {
        SharedBanner(access)
        PullToRefreshBox(isRefreshing = model.loading, onRefresh = { model.refresh() }, modifier = Modifier.weight(1f)) {
            val lists = model.lists
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                model.error?.let { code -> item { M1ErrorBanner(errorMessage(code), onRetry = { model.error = null; model.refresh() }) } }
                when {
                    lists == null -> if (model.error == null) item { Text(stringResource(Res.string.loading), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    !model.connected -> item {
                        val message = when {
                            !access.isOwner -> stringResource(Res.string.tasks_grantee_not_enabled)
                            model.linkProblem == "scope_missing" -> stringResource(Res.string.tasks_link_reconnect)
                            else -> stringResource(Res.string.tasks_link_connect)
                        }
                        GoogleLinkCard(ctx, message, canLink = access.isOwner)
                    }
                    else -> tasksContent(model, lists, access.canEdit)
                }
            }
        }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.tasksContent(model: TasksModel, lists: List<TaskList>, canEdit: Boolean) {
    item { ListBar(model, lists, canEdit) }
    if (lists.isEmpty()) {
        item { Text(stringResource(Res.string.tasks_no_lists), color = MaterialTheme.colorScheme.onSurfaceVariant) }
        return
    }
    if (canEdit && model.listId != null) item { AddTask(model) }
    val tasks = model.tasks
    if (tasks == null) {
        if (model.error == null) item { Text(stringResource(Res.string.loading), color = MaterialTheme.colorScheme.onSurfaceVariant) }
    } else {
        val rows = TasksLogic.rows(tasks)
        if (rows.isEmpty()) item { Text(stringResource(Res.string.tasks_no_tasks), color = MaterialTheme.colorScheme.onSurfaceVariant) }
        items(rows, key = { it.task.id }) { row -> TaskRowItem(model, row, rows, lists, canEdit) }
    }
    item {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(Res.string.tasks_show_completed), modifier = Modifier.weight(1f))
            Switch(checked = model.showCompleted, onCheckedChange = { model.changeShowCompleted(it) })
        }
    }
}

// ---------------------------------------------------------------- lists

@Composable
private fun ListBar(model: TasksModel, lists: List<TaskList>, canEdit: Boolean) {
    var form by remember { mutableStateOf<String?>(null) } // "new" | "rename"
    var menu by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    val current = lists.firstOrNull { it.id == model.listId }
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (lists.isNotEmpty()) {
                M1Dropdown(
                    selectedLabel = current?.title ?: "",
                    options = lists.map { it.id to it.title },
                    onSelect = { form = null; model.selectList(it) },
                    modifier = Modifier.weight(1f),
                )
            } else Box(Modifier.weight(1f))
            if (canEdit) {
                Box {
                    TextButton(onClick = { menu = true }) { Text("⋮", modifier = Modifier.semanticsLabel(stringResource(Res.string.tasks_list_menu))) }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(text = { Text(stringResource(Res.string.tasks_new_list)) }, onClick = { menu = false; form = "new" })
                        if (current != null) {
                            DropdownMenuItem(text = { Text(stringResource(Res.string.tasks_rename_list)) }, onClick = { menu = false; form = "rename" })
                            DropdownMenuItem(
                                text = { Text(stringResource(Res.string.tasks_delete_list), color = MaterialTheme.colorScheme.error) },
                                onClick = { menu = false; confirmDelete = true },
                            )
                        }
                    }
                }
            }
        }
        form?.let { mode ->
            var title by remember(mode) { mutableStateOf(if (mode == "rename") current?.title ?: "" else "") }
            val submit = {
                val t = title.trim()
                if (t.isNotEmpty() && !model.busy) {
                    if (mode == "new") model.createList(t) { ok -> if (ok) form = null }
                    else current?.let { c -> model.mutate(andLists = true, onDone = { ok -> if (ok) form = null }) { renameList(c.id, t) } }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    title, { if (it.length <= 200) title = it }, placeholder = { Text(stringResource(Res.string.tasks_list_name)) }, singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { submit() }), modifier = Modifier.weight(1f),
                )
                Button(onClick = { submit() }, enabled = title.isNotBlank() && !model.busy) { Text(stringResource(if (mode == "new") Res.string.tasks_create_list else Res.string.m1_save)) }
                TextButton(onClick = { form = null }) { Text(stringResource(Res.string.m1_cancel)) }
            }
        }
    }
    if (confirmDelete && current != null) {
        M1Confirm(
            stringResource(Res.string.tasks_delete_list), stringResource(Res.string.tasks_delete_list_confirm, current.title), stringResource(Res.string.tasks_delete),
            onConfirm = { confirmDelete = false; model.mutate(andLists = true) { deleteList(current.id) } },
            onDismiss = { confirmDelete = false },
        )
    }
}

@Composable
private fun AddTask(model: TasksModel) {
    var title by rememberSaveable { mutableStateOf("") }
    val submit = {
        val t = title.trim()
        val id = model.listId
        if (t.isNotEmpty() && id != null && !model.busy) model.mutate(onDone = { ok -> if (ok) title = "" }) { createTask(id, t) }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(
            title, { if (it.length <= 1024) title = it }, placeholder = { Text(stringResource(Res.string.tasks_add_placeholder)) }, singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { submit() }), modifier = Modifier.weight(1f),
        )
        Button(onClick = { submit() }, enabled = title.isNotBlank() && !model.busy) { Text(stringResource(Res.string.tasks_add)) }
    }
}

// ---------------------------------------------------------------- tasks

private fun Modifier.semanticsLabel(label: String): Modifier =
    this.then(Modifier.semantics { contentDescription = label })

private fun today(): String = Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault()).date.toString()

@Composable
private fun dueText(due: String): String {
    val date = try { LocalDate.parse(due) } catch (_: Exception) { return due }
    return DisplayFormat.numericDate(date, LocalDisplayPrefs.current.dateFormat, withYear = true)
}

@Composable
private fun TaskRowItem(model: TasksModel, row: TaskRow, rows: List<TaskRow>, lists: List<TaskList>, canEdit: Boolean) {
    val task = row.task
    val done = task.status == Task.Status.COMPLETED
    val overdue = TasksLogic.isOverdue(task, today())
    var menu by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    val up = TasksLogic.moveTarget(rows, task, -1)
    val down = TasksLogic.moveTarget(rows, task, 1)
    Column {
        Row(Modifier.fillMaxWidth().padding(start = (row.depth * 28).dp), verticalAlignment = Alignment.Top) {
            // Done is drawn in the text colour, not orange: orange is kept for the main action.
            Checkbox(
                checked = done,
                onCheckedChange = { model.setCompleted(task, it) },
                enabled = canEdit && !model.busy,
                colors = CheckboxDefaults.colors(
                    checkedColor = MaterialTheme.colorScheme.onSurface,
                    checkmarkColor = MaterialTheme.colorScheme.surface,
                    uncheckedColor = MaterialTheme.colorScheme.onSurfaceVariant,
                ),
            )
            Column(Modifier.weight(1f).clickable(enabled = canEdit) { editing = true }.padding(vertical = NexusSpace.sm)) {
                Text(
                    task.title.ifEmpty { "—" },
                    style = MaterialTheme.typography.bodyLarge,
                    color = if (done) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                    textDecoration = if (done) TextDecoration.LineThrough else null,
                )
                task.notes?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2) }
                task.due?.let {
                    Text(
                        (if (overdue) stringResource(Res.string.tasks_overdue) + " · " else "") + dueText(it),
                        style = MaterialTheme.typography.bodySmall.merge(NexusNumbers),
                        color = if (overdue) nexusPalette().danger else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (canEdit) {
                Box {
                    TextButton(onClick = { menu = true }) { Text("⋮", modifier = Modifier.semanticsLabel(stringResource(Res.string.tasks_row_menu))) }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(text = { Text(stringResource(Res.string.tasks_edit)) }, onClick = { menu = false; editing = true })
                        if (up != null) DropdownMenuItem(text = { Text(stringResource(Res.string.tasks_move_up)) }, onClick = { menu = false; model.mutate { moveAfter(task, up.previousTaskId) } })
                        if (down != null) DropdownMenuItem(text = { Text(stringResource(Res.string.tasks_move_down)) }, onClick = { menu = false; model.mutate { moveAfter(task, down.previousTaskId) } })
                        DropdownMenuItem(text = { Text(stringResource(Res.string.tasks_delete), color = MaterialTheme.colorScheme.error) }, onClick = { menu = false; confirmDelete = true })
                    }
                }
            }
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    }
    if (editing) EditTaskDialog(model, task, lists) { editing = false }
    if (confirmDelete) {
        M1Confirm(
            stringResource(Res.string.tasks_delete), stringResource(Res.string.tasks_delete_confirm), stringResource(Res.string.tasks_delete),
            onConfirm = { confirmDelete = false; model.mutate { delete(task) } },
            onDismiss = { confirmDelete = false },
        )
    }
}

@Composable
private fun EditTaskDialog(model: TasksModel, task: Task, lists: List<TaskList>, onClose: () -> Unit) {
    var title by remember(task.id) { mutableStateOf(task.title) }
    var notes by remember(task.id) { mutableStateOf(task.notes ?: "") }
    var due by remember(task.id) { mutableStateOf(task.due) }
    var targetList by remember(task.id) { mutableStateOf(task.listId) }
    var pickDate by remember { mutableStateOf(false) }
    val canMove = lists.size > 1 && task.parentId == null
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(Res.string.tasks_edit_task)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                OutlinedTextField(title, { if (it.length <= 1024) title = it }, label = { Text(stringResource(Res.string.tasks_title)) }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(notes, { if (it.length <= 8192) notes = it }, label = { Text(stringResource(Res.string.tasks_notes)) }, minLines = 3, modifier = Modifier.fillMaxWidth())
                Text(stringResource(Res.string.tasks_due), style = MaterialTheme.typography.labelLarge)
                Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedButton(onClick = { pickDate = true }, modifier = Modifier.weight(1f)) { Text(due?.let { dueText(it) } ?: stringResource(Res.string.tasks_no_due), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers)) }
                    if (due != null) TextButton(onClick = { due = null }) { Text(stringResource(Res.string.tasks_clear_due)) }
                }
                if (canMove) {
                    Text(stringResource(Res.string.tasks_move_to_list), style = MaterialTheme.typography.labelLarge)
                    val stay = stringResource(Res.string.tasks_stay)
                    M1Dropdown(
                        selectedLabel = if (targetList == task.listId) stay else lists.firstOrNull { it.id == targetList }?.title ?: stay,
                        options = lists.map { it.id to (if (it.id == task.listId) stay else it.title) },
                        onSelect = { targetList = it },
                    )
                    Text(stringResource(Res.string.tasks_move_to_list_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        },
        confirmButton = {
            TextButton(enabled = title.isNotBlank() && !model.busy, onClick = {
                model.mutate(onDone = { ok -> if (ok) onClose() }) { edit(task, title.trim(), notes.trim().ifEmpty { null }, due, targetList) }
            }) { Text(stringResource(Res.string.m1_save)) }
        },
        dismissButton = { TextButton(onClick = onClose) { Text(stringResource(Res.string.m1_cancel)) } },
    )
    if (pickDate) {
        val initial = try { due?.let { LocalDate.parse(it) } } catch (_: Exception) { null } ?: Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault()).date
        M1DatePickerDialog(initial, onPick = { due = it.toString() }, onDismiss = { pickDate = false })
    }
}
