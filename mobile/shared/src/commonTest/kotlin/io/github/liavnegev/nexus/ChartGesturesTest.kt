package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.ui.modules.server.ChartTouch
import io.github.liavnegev.nexus.ui.modules.server.TimeWindow
import io.github.liavnegev.nexus.ui.modules.server.decideTouch
import io.github.liavnegev.nexus.ui.modules.server.panWindow
import io.github.liavnegev.nexus.ui.modules.server.visibleRange
import io.github.liavnegev.nexus.ui.modules.server.zoomWindow
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class ChartGesturesTest {
    private fun touch(dx: Float, dy: Float, held: Long = 20, pointers: Int = 1) = decideTouch(pointers, dx, dy, held, slop = 18f, pressMs = 250)

    @Test fun sidewaysDragBelongsToTheChart() {
        assertEquals(ChartTouch.Scrub, touch(19f, 0f))
        assertEquals(ChartTouch.Scrub, touch(-40f, 30f))
        // Whenever a parent pager would start (|dx| past the slop) and the way is not mostly vertical, it is taken.
        assertEquals(ChartTouch.Scrub, touch(18.5f, 18.5f))
    }

    @Test fun verticalDragBelongsToThePage() {
        assertEquals(ChartTouch.Page, touch(0f, 19f))
        assertEquals(ChartTouch.Page, touch(10f, -40f))
        assertEquals(ChartTouch.Page, touch(5f, 60f, held = 400)) // one long jump is still a scroll
    }

    @Test fun smallMovesWaitUntilThePressIsLongEnough() {
        assertEquals(ChartTouch.Undecided, touch(5f, 5f))
        assertEquals(ChartTouch.Scrub, touch(5f, 5f, held = 250))
    }

    @Test fun twoFingersAlwaysBelongToTheChart() {
        assertEquals(ChartTouch.Transform, touch(0f, 0f, pointers = 2))
        assertEquals(ChartTouch.Transform, touch(0f, 90f, pointers = 2))
    }

    @Test fun zoomKeepsTheMomentUnderTheFingers() {
        val w = assertNotNull(zoomWindow(null, 1000.0, 2.0, 0.25, 10.0))
        assertEquals(500.0, w.spanMs)
        // 25% of 0..1000 is 250; it must still be at 25% of the new window.
        val (from, to) = visibleRange(w, 0, 1000)
        assertEquals(125L to 625L, from to to)
    }

    @Test fun zoomStopsAtTheLimits() {
        assertEquals(100.0, zoomWindow(null, 1000.0, 1000.0, 0.5, 100.0)?.spanMs)
        assertNull(zoomWindow(TimeWindow(500.0, 100.0), 1000.0, 0.1, 0.5, 100.0)) // all of it: not zoomed
        assertNull(zoomWindow(null, 1000.0, 1.0, 0.5, 100.0))
    }

    @Test fun panStaysInsideTheData() {
        val w = TimeWindow(200.0, 100.0)
        assertEquals(200.0, panWindow(w, 1000.0, 0.5)?.endOffsetMs) // to the right: earlier
        assertEquals(0.0, panWindow(w, 1000.0, -5.0)?.endOffsetMs)
        assertEquals(800.0, panWindow(w, 1000.0, 50.0)?.endOffsetMs)
        assertNull(panWindow(null, 1000.0, 0.5))
    }

    @Test fun zoomedWindowSlidesWithLiveData() {
        val w = TimeWindow(100.0, 50.0)
        assertEquals(850L to 950L, visibleRange(w, 0, 1000))
        assertEquals(860L to 960L, visibleRange(w, 10, 1010))
        assertEquals(0L to 40L, visibleRange(w, 0, 40)) // less data than the window
        assertEquals(0L to 0L, visibleRange(w, 0, 0))
    }
}
