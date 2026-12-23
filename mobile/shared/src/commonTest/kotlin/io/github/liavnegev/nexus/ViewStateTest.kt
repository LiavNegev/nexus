package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.data.REOPEN_WINDOW_MS
import io.github.liavnegev.nexus.data.ViewState
import io.github.liavnegev.nexus.ui.choice
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ViewStateTest {
    private var now = 1_000_000L
    private val store = FakeStore()
    private fun reopened() = ViewState(store) { now }

    @Test fun aModeSurvivesARestartAndAnUnknownOneFallsBack() {
        reopened().put("nutrition.range", "30")
        assertEquals(30, reopened().choice("nutrition.range", 7, listOf(7, 30, 90)))
        // The saved option is not offered any more (an account was removed, a tab renamed).
        assertEquals(7, reopened().choice("nutrition.range", 7, listOf(7, 90)))
        assertEquals(7, reopened().choice("never.saved", 7, listOf(7, 90)))
        assertEquals("a", (null as ViewState?).choice("k", "a", listOf("a", "b")))
    }

    @Test fun theLastScreenOpensWithinThreeHoursAndHomeAfter() {
        reopened().saveScreen("TASKS", "abc")
        now += REOPEN_WINDOW_MS - 1
        assertEquals("TASKS" to "abc", reopened().recentScreen()?.let { it.page to it.instanceId })
        now += 1
        assertNull(reopened().recentScreen())
    }

    @Test fun theWindowCountsFromTheLastUseNotFromOpeningTheScreen() {
        val v = reopened()
        v.saveScreen("SHOPPING", null)
        now += REOPEN_WINDOW_MS
        v.touchScreen()
        now += REOPEN_WINDOW_MS - 1
        assertEquals("SHOPPING", reopened().recentScreen()?.page)
    }

    @Test fun aClockSetBackOrACorruptEntryOpensHome() {
        reopened().saveScreen("SHOPPING", null)
        now -= 10_000
        assertNull(reopened().recentScreen())
        store.put("screen", "{broken")
        assertNull(reopened().recentScreen())
    }

    @Test fun signingOutForgetsEverything() {
        val v = reopened()
        v.saveScreen("SHOPPING", null)
        v.put("shopping.store.own", "true")
        v.clear()
        assertNull(v.recentScreen())
        assertNull(v.get("shopping.store.own"))
        assertEquals(0, store.map.size)
    }
}
