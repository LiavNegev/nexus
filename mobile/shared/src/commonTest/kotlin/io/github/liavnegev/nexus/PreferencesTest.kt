package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.NavBar
import io.github.liavnegev.nexus.data.NavItem
import io.github.liavnegev.nexus.data.NavItem.*
import io.github.liavnegev.nexus.data.NavPrefs
import io.github.liavnegev.nexus.data.NexusJson
import io.github.liavnegev.nexus.data.NoticeType
import io.github.liavnegev.nexus.data.NotificationSettings
import io.github.liavnegev.nexus.data.SavedDoc
import io.github.liavnegev.nexus.data.dropIndex
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun json(s: String) = NexusJson.parseToJsonElement(s).jsonObject

class NavPrefsTest {
    private val mine = setOf(HOME, CALENDAR, TASKS, SHOPPING, SHARED, SETTINGS)

    @Test fun theDefaultOrderIsTheServers() {
        assertEquals("home calendar tasks finance nutrition shopping server apps smartHome printer shared admin settings", NavPrefs().order.joinToString(" ") { it.id })
        assertTrue(NavPrefs.of(emptyList(), emptyList()).isDefault)
    }

    @Test fun unknownItemsAreDroppedAndMissingOnesLandAfterTheOneTheyFollow() {
        val p = NavPrefs.of(listOf("settings", "robot", "tasks", "home", "tasks"), listOf("tasks", "settings", "robot"))
        assertEquals(listOf(SETTINGS, TASKS, FINANCE, NUTRITION, SHOPPING, SERVER, APPS, SMART_HOME, PRINTER, SHARED, ADMIN, HOME, CALENDAR), p.order)
        assertEquals(setOf(TASKS), p.hidden) // Settings can never be hidden
    }

    @Test fun movingKeepsThePlacesOfItemsTheUserDoesNotHave() {
        val p = NavPrefs().moved(mine, from = 3, to = 0) // shopping to the front
        assertEquals(listOf(SHOPPING, HOME, CALENDAR, TASKS, SHARED, SETTINGS), p.listed(mine))
        assertEquals(NavItem.entries.indexOf(SERVER), p.order.indexOf(SERVER))
        assertEquals(NavItem.entries.toSet(), p.order.toSet())
        assertEquals(NavPrefs(), p.moved(mine, 0, 3))
        assertEquals(p, p.moved(mine, 0, 9))
    }

    @Test fun hidingKeepsThePlaceAndSettingsStays() {
        val p = NavPrefs().withHidden(TASKS, true).withHidden(SETTINGS, true)
        assertEquals(listOf(HOME, CALENDAR, SHOPPING, SHARED, SETTINGS), p.visible(mine))
        assertEquals(NavPrefs(), p.withHidden(TASKS, false))
    }

    @Test fun theDefaultBarIsSentAsEmptyListsAndTheSavedCopyReadsBack() {
        assertEquals("""{"order":[],"hidden":[]}""", NavBar.body(NavPrefs()).toString())
        val bar = NavBar(NavPrefs().withHidden(HOME, true).moved(mine, 5, 0), mine)
        assertEquals(bar, NavBar.fromJson(bar.toJson()))
    }

    @Test fun aRowLandsWhereMostOfItIs() {
        assertEquals(2, dropIndex(2, 40f, 100, 6))
        assertEquals(3, dropIndex(2, 60f, 100, 6))
        assertEquals(0, dropIndex(2, -900f, 100, 6))
        assertEquals(5, dropIndex(2, 900f, 100, 6))
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class SavedDocTest {
    @Test fun quickChangesAreSavedInOrderAndTheNewestStays() = runTest {
        val sent = mutableListOf<Int>()
        val gate = CompletableDeferred<Unit>()
        val doc = SavedDoc(backgroundScope, 0, { 0 }, { v: Int -> sent += v; if (v == 1) gate.await(); v })
        doc.change(1); testScheduler.runCurrent()
        doc.change(2); doc.change(3)
        assertEquals(3, doc.value)
        gate.complete(Unit); testScheduler.runCurrent()
        assertEquals(listOf(1, 3), sent)
        assertEquals(3, doc.value)
    }

    @Test fun aFailedSavePutsBackWhatTheServerHas() = runTest {
        val doc = SavedDoc(backgroundScope, 7, { 7 }, { _: Int -> throw ApiException(500) })
        doc.change(8)
        assertEquals(8, doc.value)
        testScheduler.runCurrent()
        assertEquals(7, doc.value)
        assertTrue(doc.saveFailed)
    }

    @Test fun anAnswerFromBeforeTheChangeDoesNotUndoIt() = runTest {
        val gate = CompletableDeferred<Unit>()
        val doc = SavedDoc(backgroundScope, 1, { gate.await(); 1 }, { v: Int -> v })
        doc.refresh(); testScheduler.runCurrent()
        doc.change(2); testScheduler.runCurrent()
        gate.complete(Unit); testScheduler.runCurrent()
        assertEquals(2, doc.value)
    }

    @Test fun anOlderServerIsNoticed() = runTest {
        val doc = SavedDoc<Int>(backgroundScope, null, { throw ApiException(404) }, { it })
        assertNull(doc.supported)
        doc.refresh(); testScheduler.runCurrent()
        assertEquals(false, doc.supported)
    }
}

class NotificationSettingsTest {
    private val answer = json(
        """{"prefs":{"enabled":true,"meals":{"enabled":true,"times":{"breakfast":"08:15","lunch":null,"dinner":"20:30","snack":null}},
        "calendar":{"enabled":false,"leadMinutes":15},"tasks":{"enabled":false,"daysBefore":1,"time":"09:00"},
        "serverContainers":{"enabled":true},"serverDisk":{"enabled":false},"printerFinished":{"enabled":true},"printerFailed":{"enabled":true},"vacuum":{"enabled":false}},
        "sources":{"meals":{"available":true,"reason":null},"calendar":{"available":false,"reason":"google_not_connected"}},"webPushKey":null}""",
    )

    @Test fun theWholeDocumentGoesBackWithNullsAndWhatANewerServerAdded() {
        val s = NotificationSettings.fromJson(answer)
        assertEquals("08:15", s.prefs.meals.times["breakfast"])
        assertFalse(s.available(NoticeType.CALENDAR))
        assertEquals("google_not_connected", s.unavailable["calendar"])
        assertTrue(s.available(NoticeType.MEALS))
        assertEquals(answer.getValue("prefs").jsonObject.toMap(), s.body().toMap())
    }
}
