package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.apis.TasksApi
import io.github.liavnegev.nexus.api.models.ListTaskLists200Response
import io.github.liavnegev.nexus.api.models.ListTasks200Response
import io.github.liavnegev.nexus.api.models.Task
import io.github.liavnegev.nexus.api.models.TaskList
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import io.ktor.http.HttpMethod

/** Google Tasks calls for one instance (`null` = the user's own). Reads are cached; writes are not. */
class TasksRepository(private val repo: Repository, private val instance: String?) {
    private val api get() = repo.api(::TasksApi)
    private val raw = M1Raw(repo)
    private val key get() = instance ?: "own"

    suspend fun lists(): Loaded<ListTaskLists200Response> =
        repo.cached("tasks.lists.$key", ListTaskLists200Response.serializer()) { api.listTaskLists(instance) }

    suspend fun tasks(listId: String, showCompleted: Boolean): Loaded<ListTasks200Response> =
        repo.cached("tasks.items.$key.$listId.$showCompleted", ListTasks200Response.serializer()) { api.listTasks(listId, instance, showCompleted) }

    suspend fun createList(title: String): TaskList =
        repo.call { raw.send<TaskList>(HttpMethod.Post, "/tasks/lists", instance, jsonOf("title" to title)) }

    suspend fun renameList(listId: String, title: String): TaskList =
        repo.call { raw.send<TaskList>(HttpMethod.Patch, "/tasks/lists/$listId", instance, jsonOf("title" to title)) }

    suspend fun deleteList(listId: String) {
        repo.call { raw.send<Unit>(HttpMethod.Delete, "/tasks/lists/$listId", instance) }
    }

    suspend fun createTask(listId: String, title: String): Task =
        repo.call { raw.send<Task>(HttpMethod.Post, "/tasks/lists/$listId/tasks", instance, jsonOf("title" to title)) }

    /** Complete or reopen. */
    suspend fun setCompleted(task: Task, completed: Boolean): Task =
        patch(task, jsonOf("status" to if (completed) "completed" else "needsAction"))

    /** [due] is "YYYY-MM-DD" or null to clear it; [notes] null clears; [moveToListId] only when moving. */
    suspend fun edit(task: Task, title: String, notes: String?, due: String?, moveToListId: String?): Task {
        val fields = mutableListOf<Pair<String, Any?>>("title" to title, "notes" to notes, "due" to due)
        if (moveToListId != null && moveToListId != task.listId) fields += "moveToListId" to moveToListId
        return patch(task, jsonOf(*fields.toTypedArray()))
    }

    /** Puts [task] right after [previousTaskId] (null = first among its siblings). */
    suspend fun moveAfter(task: Task, previousTaskId: String?): Task = patch(task, jsonOf("previousTaskId" to previousTaskId))

    suspend fun delete(task: Task) {
        repo.call { raw.send<Unit>(HttpMethod.Delete, "/tasks/lists/${task.listId}/tasks/${task.id}", instance) }
    }

    private suspend fun patch(task: Task, body: kotlinx.serialization.json.JsonObject): Task =
        repo.call { raw.send<Task>(HttpMethod.Patch, "/tasks/lists/${task.listId}/tasks/${task.id}", instance, body) }
}
