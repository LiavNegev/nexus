package io.github.liavnegev.nexus.ui

import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.ui.modules.Destination
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class TabSwipeTest {
    private fun page(d: Destination, instance: String? = null) = Screen.Module(d, instance)
    private val tabs = tabScreens(listOf("server", "shopping", "tasks", "calendar"), isAdmin = true)

    @Test fun tabsFollowTheWebOrderWithHomeFirstAndAdminLast() {
        assertEquals(
            listOf(Screen.Home, page(Destination.CALENDAR), page(Destination.TASKS), page(Destination.SHOPPING), page(Destination.SERVER), page(Destination.ADMIN)),
            tabs,
        )
    }

    @Test fun adminPagesAreOnlyForAdmins() {
        val mine = tabScreens(listOf("server", "apps", "calendar"), isAdmin = false)
        assertEquals(listOf(Screen.Home, page(Destination.CALENDAR)), mine)
        assertFalse(page(Destination.SERVER) in tabScreens(null, isAdmin = false))
        assertTrue(page(Destination.SERVER) in tabScreens(null, isAdmin = true))
    }

    @Test fun onlyTheBarsOwnPagesSwipe() {
        assertEquals(0, swipeIndex(tabs, listOf(Screen.Home)))
        assertEquals(4, swipeIndex(tabs, listOf(Screen.Home, page(Destination.SERVER))))
        val still = listOf(
            listOf(Screen.Home, Screen.Settings),
            listOf(Screen.Home, page(Destination.NOTIFICATIONS)),
            listOf(Screen.Home, page(Destination.ACCOUNT)),
            listOf(Screen.Home, page(Destination.SERVER), page(Destination.SERVER, "container:web")),
            listOf(Screen.Home, page(Destination.SHOPPING, "0b2c")), // someone else's list
            listOf(Screen.Home, page(Destination.NOTIFICATIONS), page(Destination.CALENDAR)), // has a back arrow
            listOf(Screen.Home, page(Destination.PRINTER)), // not in the bar
            listOf(Screen.SignIn),
        )
        still.forEach { assertEquals(-1, swipeIndex(tabs, it), it.toString()) }
    }

    @Test fun theFingerMovingRightBringsTheNextTab() {
        assertEquals(1, tabStep(30f)) // Home is on the far right, so the next tab is on the left
        assertEquals(-1, tabStep(-30f))
        assertEquals(0, tabStep(0f))
    }

    @Test fun aSlowDragTurnsThePagePastTheMiddle() {
        assertEquals(1, settleStep(600f, 1000, 0f, 400f))
        assertEquals(-1, settleStep(-600f, 1000, 0f, 400f))
        assertEquals(0, settleStep(400f, 1000, 100f, 400f))
        assertEquals(0, settleStep(0f, 1000, 2000f, 400f))
    }

    @Test fun aFlickDecidesByItsDirection() {
        assertEquals(1, settleStep(80f, 1000, 900f, 400f))
        assertEquals(-1, settleStep(-80f, 1000, -900f, 400f))
        assertEquals(0, settleStep(800f, 1000, -900f, 400f)) // thrown back
        assertEquals(0, settleStep(-20f, 1000, -900f, 400f)) // thrown back a little too far
    }

    @Test fun theBackGestureStripsAreTheSystems() {
        assertTrue(inBackGestureZone(10f, 1080, 80, 80))
        assertTrue(inBackGestureZone(1000f, 1080, 80, 80))
        assertFalse(inBackGestureZone(80f, 1080, 80, 80))
        assertFalse(inBackGestureZone(0f, 1080, 0, 0)) // three-button navigation has none
    }

    @Test fun theBarScrollsOnlyAsFarAsNeeded() {
        assertEquals(0, barScrollFor(4f, 0, 200)) // the fifth tab is already in view
        assertEquals(100, barScrollFor(4.5f, 0, 200))
        assertEquals(200, barScrollFor(5f, 0, 200))
        assertEquals(600, barScrollFor(3f, 900, 200))
        assertEquals(0, barScrollFor(0f, 900, 200))
    }

    @Test fun afterASwipeTheNewPageIsWhereItWasUnderTheFinger() {
        val home: Screen = Screen.Home
        val next: Screen = page(Destination.CALENDAR)
        val s = TabSwipeState().apply { widthPx = 1000 }
        s.grab(home)
        s.dragBy(700f, hasPrevious = false, hasNext = true)
        assertEquals(0.7f, s.fractionOf(home))
        s.rebase(next, 1)
        assertEquals(-0.3f, s.fractionOf(next), 0.0001f) // highlight: 0 + 0.7 = 1 - 0.3
        assertEquals(0f, s.offsetOf(page(Destination.TASKS))) // a page opened by a tap is in place
    }

    @Test fun theFirstAndLastPagesDoNotMoveOutwards() {
        val s = TabSwipeState().apply { widthPx = 1000 }
        s.grab(Screen.Home)
        s.dragBy(-300f, hasPrevious = false, hasNext = true)
        assertEquals(0f, s.offsetOf(Screen.Home))
        s.dragBy(5000f, hasPrevious = false, hasNext = true)
        assertEquals(1000f, s.offsetOf(Screen.Home))
    }
}
