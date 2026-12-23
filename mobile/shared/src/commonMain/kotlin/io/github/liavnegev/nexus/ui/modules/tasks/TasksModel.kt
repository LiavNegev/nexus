package io.github.liavnegev.nexus.ui.modules.tasks

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.api.models.Task
import io.github.liavnegev.nexus.api.models.TaskList
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.TasksRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** Error codes the page has a message for. */
internal val KNOWN_TASK_ERRORS = setOf("not_connected", "scope_missing", "not_found", "google_error", "invalid_body", "failed", "network", "timeout", "rate_limited")

internal fun taskErrorCode(e: Exception): String = when {
    e is ApiException -> if (e.code in KNOWN_TASK_ERRORS) e.code!! else if (e.status == 429) "rate_limited" else "failed"
    e::class.simpleName?.contains("Timeout") == true -> "timeout"
    else -> "network"
}

private class Snapshot(val listId: String, val showCompleted: Boolean, val items: List<Task>)

/** The Tasks page's state: Google task lists, the open list's tasks, and one running change. */
@Stable
class TasksModel(
    private val scope: CoroutineScope,
    private val repo: TasksRepository,
    /** The list that was open last time; one that no longer exists gives way to the first list. */
    initialListId: String? = null,
    initialShowCompleted: Boolean = false,
    /** Told which list the user opens, to remember it. */
    private val onList: (String) -> Unit = {},
    private val onShowCompleted: (Boolean) -> Unit = {},
) {
    var lists by mutableStateOf<List<TaskList>?>(null)
        private set
    /** False until the owner has linked Google (or granted the Tasks scope). */
    var connected by mutableStateOf(true)
        private set
    /** `not_connected` or `scope_missing` when the server said so with a 409. */
    var linkProblem by mutableStateOf<String?>(null)
        private set
    var listId by mutableStateOf(initialListId)
        private set
    var showCompleted by mutableStateOf(initialShowCompleted)
        private set
    private var snapshot by mutableStateOf<Snapshot?>(null)
    var error by mutableStateOf<String?>(null)
    var busy by mutableStateOf(false)
        private set
    var loading by mutableStateOf(false)
        private set
    var offlineSinceMs by mutableStateOf<Long?>(null)
        private set
    private var loadFailed = false

    /** The open list's tasks; null while another list or filter is loading. */
    val tasks: List<Task>? get() = snapshot?.takeIf { it.listId == listId && it.showCompleted == showCompleted }?.items

    private fun clearLoadError() {
        if (loadFailed) { loadFailed = false; error = null }
    }

    private suspend fun reloadLists() {
        try {
            val l = repo.lists()
            clearLoadError()
            offlineSinceMs = l.offlineSinceMs
            connected = l.value.connected
            linkProblem = null
            lists = l.value.lists
            val current = listId
            if (current == null || l.value.lists.none { it.id == current }) listId = l.value.lists.firstOrNull()?.id
        } catch (e: CancellationException) {
            throw e
        } catch (e: UnauthorizedException) {
            // The controller already moved the user to sign-in.
        } catch (e: ApiException) {
            val code = taskErrorCode(e)
            if (e.status == 409 && (code == "not_connected" || code == "scope_missing")) {
                connected = false
                linkProblem = code
                lists = emptyList()
            } else { loadFailed = true; error = code }
        } catch (e: Exception) {
            loadFailed = true
            error = taskErrorCode(e)
        }
    }

    private suspend fun reloadTasks() {
        val id = listId ?: return
        val completed = showCompleted
        if (!connected) return
        try {
            val l = repo.tasks(id, completed)
            // An answer for a list or filter the user has already left is dropped.
            if (listId == id && showCompleted == completed) {
                clearLoadError()
                offlineSinceMs = l.offlineSinceMs ?: offlineSinceMs
                snapshot = Snapshot(id, completed, l.value.tasks)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: UnauthorizedException) {
        } catch (e: Exception) {
            loadFailed = true
            error = taskErrorCode(e)
        }
    }

    fun refresh() {
        if (loading) return
        scope.launch {
            loading = true
            try { reloadLists(); reloadTasks() } finally { loading = false }
        }
    }

    fun selectList(id: String) {
        listId = id
        onList(id)
        scope.launch { reloadTasks() }
    }

    fun changeShowCompleted(value: Boolean) {
        showCompleted = value
        onShowCompleted(value)
        scope.launch { reloadTasks() }
    }

    /** Runs a change, then reloads what is really in Google; a failure shows its message. */
    fun mutate(andLists: Boolean = false, onDone: (Boolean) -> Unit = {}, action: suspend TasksRepository.() -> Unit) {
        scope.launch {
            busy = true
            error = null
            loadFailed = false
            var ok = true
            try {
                repo.action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
                ok = false
            } catch (e: Exception) {
                ok = false
                error = taskErrorCode(e)
            }
            if (andLists) reloadLists()
            reloadTasks()
            busy = false
            onDone(ok)
        }
    }

    /** Shows the new status at once; the reload that follows confirms or corrects it. */
    fun setCompleted(task: Task, completed: Boolean) {
        val status = if (completed) Task.Status.COMPLETED else Task.Status.NEEDS_ACTION
        snapshot = snapshot?.let { s -> Snapshot(s.listId, s.showCompleted, s.items.map { if (it.id == task.id) it.copy(status = status) else it }) }
        mutate { this.setCompleted(task, completed) }
    }

    fun createList(title: String, onDone: (Boolean) -> Unit) {
        mutate(andLists = true, onDone = onDone) { createList(title).also { created -> this@TasksModel.listId = created.id; onList(created.id) } }
    }
}
