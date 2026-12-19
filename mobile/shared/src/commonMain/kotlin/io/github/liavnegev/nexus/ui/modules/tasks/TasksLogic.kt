package io.github.liavnegev.nexus.ui.modules.tasks

import io.github.liavnegev.nexus.api.models.Task

/** One task as the list draws it: how deep it sits and which sibling group it belongs to. */
data class TaskRow(val task: Task, val depth: Int, val groupParentId: String?, val orphan: Boolean)

/** Where a move puts the task: right after [previousTaskId] among its siblings (null = first). */
data class MoveTarget(val previousTaskId: String?)

/** Pure list logic of the Tasks page (a port of the web panel's `taskRows`). */
object TasksLogic {
    /** Google's `position` is a zero-padded string: plain string order is the real order. */
    private val byPosition = Comparator<Task> { a, b -> compareValuesBy(a, b, { it.position }, { it.id }) }

    /**
     * Google returns a list's tasks flat: each task only knows its parent and its position among
     * siblings. This rebuilds the tree: top-level tasks by position, each followed by its
     * children. A task whose parent is missing (e.g. a completed parent that is hidden) is drawn
     * at the top level.
     */
    fun rows(tasks: List<Task>): List<TaskRow> {
        val ids = tasks.map { it.id }.toSet()
        val children = LinkedHashMap<String?, MutableList<Task>>()
        val orphans = HashSet<String>()
        for (task in tasks) {
            var key = task.parentId
            if (key != null && (key !in ids || key == task.id)) {
                orphans.add(task.id)
                key = null
            }
            children.getOrPut(key) { mutableListOf() }.add(task)
        }
        val rows = mutableListOf<TaskRow>()
        val placed = HashSet<String>()
        fun walk(parentId: String?, depth: Int) {
            for (task in (children[parentId] ?: emptyList<Task>()).sortedWith(byPosition)) {
                if (!placed.add(task.id)) continue // a parent loop in bad data must not recurse forever
                rows.add(TaskRow(task, depth, parentId, task.id in orphans))
                walk(task.id, depth + 1)
            }
        }
        walk(null, 0)
        // Anything still unplaced sits in a parent cycle: show it rather than lose it.
        for (task in tasks.filter { it.id !in placed }.sortedWith(byPosition)) rows.add(TaskRow(task, 0, null, true))
        return rows
    }

    /** The rows' tasks that share a parent group (orphans left out: their real parent is elsewhere). */
    fun siblings(rows: List<TaskRow>, groupParentId: String?): List<Task> =
        rows.filter { !it.orphan && it.groupParentId == groupParentId }.map { it.task }

    /** The move of [task] one step up (-1) or down (+1) within its siblings, or null when it cannot move. */
    fun moveTarget(rows: List<TaskRow>, task: Task, direction: Int): MoveTarget? {
        val row = rows.firstOrNull { it.task.id == task.id } ?: return null
        if (row.orphan) return null
        val group = siblings(rows, row.groupParentId)
        val index = group.indexOfFirst { it.id == task.id }
        val target = index + direction
        if (index < 0 || target !in group.indices) return null
        // "After" the sibling that should end up above the task.
        return MoveTarget(if (direction < 0) group.getOrNull(target - 1)?.id else group[target].id)
    }

    /** Is an open task past its due date ("YYYY-MM-DD" strings compare as dates)? */
    fun isOverdue(task: Task, today: String): Boolean =
        task.status == Task.Status.NEEDS_ACTION && task.due != null && task.due < today
}
