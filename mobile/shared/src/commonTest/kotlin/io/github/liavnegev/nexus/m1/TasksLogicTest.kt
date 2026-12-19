package io.github.liavnegev.nexus.m1

import io.github.liavnegev.nexus.api.models.Task
import io.github.liavnegev.nexus.ui.modules.tasks.MoveTarget
import io.github.liavnegev.nexus.ui.modules.tasks.TasksLogic
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TasksLogicTest {
    private fun t(id: String, pos: String, parent: String? = null, due: String? = null, done: Boolean = false) =
        Task(id, "l", id, null, if (done) Task.Status.COMPLETED else Task.Status.NEEDS_ACTION, due, null, parent, pos)

    @Test fun childrenFollowTheirParentAndSiblingsSortByPosition() {
        val rows = TasksLogic.rows(listOf(t("b", "02"), t("a1", "01", parent = "a"), t("a", "01"), t("a2", "02", parent = "a")))
        assertEquals(listOf("a", "a1", "a2", "b"), rows.map { it.task.id })
        assertEquals(listOf(0, 1, 1, 0), rows.map { it.depth })
    }

    @Test fun aTaskWhoseParentIsMissingIsDrawnAtTheTopAsAnOrphan() {
        val rows = TasksLogic.rows(listOf(t("x", "01", parent = "gone"), t("y", "02")))
        assertEquals(listOf("x", "y"), rows.map { it.task.id })
        assertTrue(rows[0].orphan)
        assertEquals(0, rows[0].depth)
        assertNull(rows[0].groupParentId)
    }

    @Test fun parentLoopsDoNotHangAndLoseNothing() {
        val rows = TasksLogic.rows(listOf(t("a", "01", parent = "b"), t("b", "02", parent = "a")))
        assertEquals(setOf("a", "b"), rows.map { it.task.id }.toSet())
    }

    @Test fun movingUpAndDownPicksThePreviousSibling() {
        val rows = TasksLogic.rows(listOf(t("a", "01"), t("b", "02"), t("c", "03")))
        val b = rows[1].task
        assertEquals(MoveTarget(null), TasksLogic.moveTarget(rows, b, -1)) // first among siblings
        assertEquals(MoveTarget("c"), TasksLogic.moveTarget(rows, b, 1)) // after c
        assertNull(TasksLogic.moveTarget(rows, rows[0].task, -1))
        assertNull(TasksLogic.moveTarget(rows, rows[2].task, 1))
        assertEquals(MoveTarget("a"), TasksLogic.moveTarget(rows, rows[2].task, -1))
    }

    @Test fun overdueOnlyForOpenTasksBeforeToday() {
        assertTrue(TasksLogic.isOverdue(t("a", "1", due = "2026-12-18"), "2026-12-19"))
        assertFalse(TasksLogic.isOverdue(t("a", "1", due = "2026-12-19"), "2026-12-19"))
        assertFalse(TasksLogic.isOverdue(t("a", "1", due = "2026-12-01", done = true), "2026-12-19"))
        assertFalse(TasksLogic.isOverdue(t("a", "1"), "2026-12-19"))
    }
}
