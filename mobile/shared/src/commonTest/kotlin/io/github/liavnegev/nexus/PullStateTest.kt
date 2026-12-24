package io.github.liavnegev.nexus.ui

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PullStateTest {
    @Test fun aLongPullRefreshesOnce() {
        val s = PullState(100f)
        assertEquals(200f, s.pull(200f)) // the finger's whole move belongs to the pull
        assertEquals(100f, s.pulledPx)
        assertTrue(s.release())
        assertFalse(s.release()) // the list's own "fling" may report the same release again
    }

    @Test fun aShortPullDoesNotRefresh() {
        val s = PullState(100f)
        s.pull(150f)
        assertEquals(75f, s.pulledPx)
        assertFalse(s.release())
    }

    @Test fun movingBackUpCancelsThePullBeforeThePageScrolls() {
        val s = PullState(100f)
        s.pull(200f)
        assertEquals(-200f, s.giveBack(-250f)) // the other 50 scroll the page
        assertEquals(0f, s.pulledPx)
        assertFalse(s.release())
        assertEquals(0f, s.giveBack(-10f))
    }

    @Test fun withoutAPullNothingHappens() {
        val s = PullState(100f)
        assertEquals(0f, s.pull(-30f))
        assertFalse(s.release())
    }

    @Test fun aNewPullTakesOverFromTheWayBack() {
        val s = PullState(100f)
        s.pull(100f); s.release()
        s.moveTo(20f)
        assertEquals(20f, s.pulledPx)
        s.pull(20f)
        s.moveTo(0f) // the old animation is still running
        assertEquals(30f, s.pulledPx)
    }

    @Test fun thePhoneTicksOncePerPullWhenItIsLongEnough() {
        var ticks = 0
        val s = PullState(100f) { ticks++ }
        s.pull(199f)
        assertEquals(0, ticks)
        s.pull(1f)
        assertEquals(1, ticks)
        // Back and forth around the threshold with the finger still down: no second tick.
        s.giveBack(-60f); s.pull(60f); s.pull(50f)
        assertEquals(1, ticks)
        assertTrue(s.release())
        s.moveTo(0f)
        s.pull(200f) // a new pull
        assertEquals(2, ticks)
    }

    @Test fun theSpinnerMovingByItselfDoesNotTick() {
        var ticks = 0
        val s = PullState(100f) { ticks++ }
        s.moveTo(100f)
        assertEquals(0, ticks)
        assertFalse(s.release())
    }
}
