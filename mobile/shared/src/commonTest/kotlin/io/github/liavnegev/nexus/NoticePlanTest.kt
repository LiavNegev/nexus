package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.api.models.TimeFormat
import io.github.liavnegev.nexus.data.DisplayPrefs
import io.github.liavnegev.nexus.notify.*
import io.github.liavnegev.nexus.resources.*
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.datetime.TimeZone
import kotlinx.serialization.json.JsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Instant

private const val MIN = 60_000L
private const val H = 60 * MIN
private val T0 = Instant.parse("2026-12-28T12:00:00Z").toEpochMilliseconds()
private fun iso(ms: Long) = Instant.fromEpochMilliseconds(ms).toString()

private fun meal(at: Long, key: String = "nutrition:meal:2026-12-28:lunch") =
    UpcomingItem(key, iso(at), "nutrition.mealReminder", mapOf("meal" to JsonPrimitive("lunch")), "/nutrition")
private fun event(at: Long, start: Long, key: String = "calendar:e1") =
    UpcomingItem(key, iso(at), "calendar.eventSoon", mapOf("title" to JsonPrimitive("Dentist"), "at" to JsonPrimitive(iso(start))), "/calendar")
private fun alert(id: String, at: Long, read: Boolean = false, key: String? = "exited:web") =
    ServerNotice(id, "server.containerExited", mapOf("name" to JsonPrimitive("web")), "/server", if (read) iso(at + 1) else null, iso(at), key)
private fun written(item: UpcomingItem, at: Long = item.atMs, read: Boolean = false) =
    ServerNotice("id-${item.key}", item.kind, item.params, item.link, if (read) iso(at + 1) else null, iso(at), item.key)
private fun up(vararg items: UpcomingItem, now: Long = T0, push: Boolean = true) = Upcoming(push, iso(now), items.toList())
private val started = NoticeState(sinceMs = T0 - H)

class NoticePlanTest {
    @Test fun nothingOldShowsOnTheFirstRun() {
        val plan = planOnline(NoticeState(), listOf(alert("a", T0 - MIN), alert("b", T0 - 48 * H)), up(meal(T0 + H)), T0)
        assertTrue(plan.show.isEmpty())
        assertEquals(1, plan.state.scheduled.size)
        // What comes after it does show, and the old ones still do not.
        val next = planOnline(plan.state, listOf(alert("c", T0 + MIN), alert("a", T0 - MIN)), up(now = T0 + 2 * MIN), T0 + 2 * MIN)
        assertEquals(listOf("c"), next.show.map { it.tag })
    }

    @Test fun aServerNoticeShowsOnce() {
        val list = listOf(alert("a", T0 - MIN))
        val first = planOnline(started, list, up(), T0)
        assertEquals(listOf("a"), first.show.map { it.tag })
        assertTrue(planOnline(first.state, list, up(), T0 + MIN).show.isEmpty())
    }

    @Test fun theSameContainerMayFailAgain() {
        val first = planOnline(started, listOf(alert("a", T0 - MIN)), up(), T0)
        assertEquals(listOf("b"), planOnline(first.state, listOf(alert("b", T0), alert("a", T0 - MIN, read = true)), up(), T0 + MIN).show.map { it.tag })
    }

    @Test fun whatWasReadElsewhereIsNotShownAndLeavesTheShade() {
        assertTrue(planOnline(started, listOf(alert("a", T0 - MIN, read = true)), up(), T0).show.isEmpty())
        val shown = planOnline(started, listOf(alert("a", T0 - MIN)), up(), T0)
        val later = planOnline(shown.state, listOf(alert("a", T0 - MIN, read = true)), up(), T0 + MIN)
        assertEquals(setOf("a"), later.dismiss)
        assertTrue(later.state.posted.isEmpty())
    }

    @Test fun aReminderShowsOnceWhicheverWayItComesFirst() {
        val m = meal(T0)
        val byAlarm = planOnline(started.copy(scheduled = listOf(m)), emptyList(), up(m), T0)
        assertEquals(listOf(m.key), byAlarm.show.map { it.tag })
        assertTrue(planOnline(byAlarm.state, listOf(written(m)), up(m), T0 + MIN).show.isEmpty())

        val byList = planOnline(started.copy(scheduled = listOf(m)), listOf(written(m)), up(m), T0 + MIN)
        assertEquals(1, byList.show.size)
        assertTrue(planOffline(byList.state, T0 + 2 * MIN).show.isEmpty())
    }

    @Test fun aLoggedMealShowsNothing() {
        val waiting = started.copy(scheduled = listOf(meal(T0)))
        val plan = planOnline(waiting, emptyList(), up(), T0)
        assertTrue(plan.show.isEmpty())
        assertTrue(plan.state.scheduled.isEmpty())
        // Logged between the server's reminder and a late alarm.
        assertTrue(planOnline(waiting, listOf(written(meal(T0))), up(now = T0 + 5 * MIN), T0 + 5 * MIN).show.isEmpty())
    }

    @Test fun withoutTheServerTheReminderStillShows() {
        val m = meal(T0); val later = event(T0 + H, T0 + 2 * H)
        val plan = planOffline(started.copy(scheduled = listOf(m, later)), T0)
        assertEquals(listOf(m.key), plan.show.map { it.tag })
        assertEquals(listOf(later), plan.state.scheduled)
        assertTrue(planOffline(plan.state, T0 + MIN).show.isEmpty())
        // The server's own copy arrives when the connection is back.
        assertTrue(planOnline(plan.state, listOf(written(m)), up(m), T0 + MIN).show.isEmpty())
    }

    @Test fun tooLateIsNotShown() {
        val state = started.copy(scheduled = listOf(meal(T0 - 3 * H), event(T0 - H, T0 - 50 * MIN), event(T0 - H, T0 + MIN, "calendar:e2")))
        assertEquals(listOf("calendar:e2"), planOffline(state, T0).show.map { it.tag })
        assertTrue(planOnline(started.copy(sinceMs = T0 - 24 * H), listOf(written(meal(T0 - 5 * H))), up(), T0).show.isEmpty())
        assertTrue(planOnline(started.copy(sinceMs = T0 - 240 * H), listOf(alert("a", T0 - 96 * H)), up(), T0).show.isEmpty())
    }

    @Test fun theAlarmsFollowTheServersList() {
        val state = started.copy(scheduled = listOf(meal(T0 + H), event(T0 + H, T0 + 2 * H)))
        val moved = event(T0 + 3 * H, T0 + 4 * H)
        assertEquals(listOf(moved), planOnline(state, emptyList(), up(moved), T0).state.scheduled)
    }

    @Test fun theMasterSwitchStopsEverythingAndStartsAfresh() {
        val off = planOnline(started.copy(scheduled = listOf(meal(T0 + H))), listOf(alert("a", T0 - MIN)), up(push = false), T0)
        assertTrue(off.show.isEmpty())
        assertTrue(off.state.scheduled.isEmpty())
        // On again: what piled up meanwhile is not news.
        assertTrue(planOnline(off.state, listOf(alert("a", T0 - MIN)), up(now = T0 + H), T0 + H).show.isEmpty())
    }

    @Test fun oldEntriesAreForgottenButNeverShownAgain() {
        val first = planOnline(started, listOf(alert("a", T0 - MIN)), up(), T0)
        val month = T0 + 30 * 24 * H
        val later = planOnline(first.state, emptyList(), up(now = month), month)
        assertTrue(later.state.handled.isEmpty())
        assertTrue(planOnline(later.state, listOf(alert("a", T0 - MIN)), up(now = month), month).show.isEmpty())
    }

    @Test fun everyWakeUpButTheLastEndsBeforeTheReminder() {
        for (left in listOf(3 * MIN, 20 * MIN, 2 * H, 20 * H, 36 * H)) {
            var now = T0
            val at = T0 + left
            var wakes = 0
            while (true) {
                val wake = nextWake(now, at, mayStep = true)
                val latest = wake + minOf((wake - now) * 3 / 4, H) // Android's own rule for an inexact alarm
                wakes++
                if (wake == at) { assertTrue(latest - at <= 90_000, "late by ${latest - at}"); break }
                assertTrue(latest <= at, "$left: ${latest - at}")
                now = latest
            }
            assertTrue(wakes <= 7, "$wakes wake-ups")
        }
        assertEquals(T0 + 20 * H, nextWake(T0, T0 + 20 * H, mayStep = false))
        assertEquals(T0, nextWake(T0, T0 - MIN, mayStep = true))
    }

    @Test fun theTextsSayWhenInThePersonsFormat() {
        val zone = TimeZone.of("Asia/Jerusalem")
        val now = Instant.fromEpochMilliseconds(T0)
        fun text(start: Long, p: DisplayPrefs = DisplayPrefs()) = event(T0, start).let { shadeText(it.kind, it.params, p, now, zone) }
        assertEquals(NoticeTitle.Plain("Dentist"), text(T0 + H).title)
        assertEquals(NoticeLine(Res.string.notif_event_text, listOf("15:00")), text(T0 + H).text)
        assertEquals(Res.string.notif_event_text_tomorrow, text(T0 + 24 * H).text.text)
        assertTrue("3:00 PM" in text(T0 + H, DisplayPrefs(timeFormat = TimeFormat._12H)).text.args.single().toString())
        assertNull(noticeLine("vacuum.stuck", emptyMap(), DisplayPrefs(), now))
        assertEquals(Res.string.notif_unknown, shadeText("vacuum.stuck", emptyMap(), DisplayPrefs(), now).text.text)
    }
}

class NoticeEngineTest {
    private class Phone : NoticePlatform {
        var allowed = true
        var alarm: Long? = null
        val shade = mutableListOf<String>()
        var shown = 0
        override fun mayShow() = allowed
        override suspend fun show(notice: Notice) { shade += notice.tag; shown++ }
        override fun dismiss(tag: String) { shade -= tag }
        override fun dismissAll() = shade.clear()
        override fun setWake(atMs: Long?) { alarm = atMs }
        override fun mayStep() = false
    }
    private val phone = Phone()
    private val store = FakeStore()
    private var now = T0
    private var token: String? = "tok"
    private var answer: suspend () -> NoticeAnswer = { NoticeAnswer.Unreachable }
    /** A new one each time, as after a restart of the app. */
    private fun engine() = NoticeEngine(store, { answer() }, { token }, phone, { now })
    private fun server(list: List<ServerNotice> = emptyList(), vararg items: UpcomingItem) { answer = { NoticeAnswer.Ok(list, up(*items, now = now)) } }

    @Test fun theAlarmRingsAndTheReminderShowsOnceAlsoAfterARestart() = runTest {
        val m = meal(T0 + H)
        server(emptyList(), m); engine().sync()
        assertEquals(m.atMs, phone.alarm)
        now = m.atMs
        engine().onAlarm()
        server(listOf(written(m)), m)
        engine().sync(); engine().onAlarm(); engine().restore()
        assertEquals(1, phone.shown)
        assertNull(phone.alarm)
    }

    @Test fun aServerThatDoesNotAnswerInTimeDoesNotHoldTheReminderUp() = runTest {
        val m = meal(T0 + H)
        server(emptyList(), m); engine().sync()
        now = m.atMs
        answer = { awaitCancellation() }
        engine().onAlarm()
        assertEquals(listOf(m.key), phone.shade)
        assertTrue(testScheduler.currentTime <= 7_000)
    }

    @Test fun beforeItsTimeTheAlarmOnlySetsTheNextOne() = runTest {
        server(emptyList(), meal(T0 + H)); engine().sync()
        phone.alarm = null
        answer = { error("must not ask") }
        engine().restore()
        assertEquals(T0 + H, phone.alarm)
    }

    @Test fun signingOutLeavesNothing() = runTest {
        server(emptyList(), meal(T0 + H)); engine().sync()
        server(listOf(alert("a", T0 + MIN)), meal(T0 + H)); now = T0 + 2 * MIN; engine().sync()
        assertEquals(listOf("a"), phone.shade)
        token = null
        engine().sync()
        assertTrue(store.map.isEmpty()); assertTrue(phone.shade.isEmpty()); assertNull(phone.alarm)
    }

    @Test fun anAnswerForAnotherAccountIsDropped() = runTest {
        engine().let { server(); it.sync() }
        val gate = CompletableDeferred<Unit>()
        answer = { gate.await(); NoticeAnswer.Ok(listOf(alert("a", T0 + MIN)), up(now = T0 + 2 * MIN)) }
        val running = launch { engine().sync() }
        testScheduler.runCurrent()
        token = "someone else"
        gate.complete(Unit); running.join()
        assertEquals(0, phone.shown)
    }

    @Test fun withoutPermissionNothingPilesUp() = runTest {
        server(); engine().sync()
        phone.allowed = false
        server(listOf(alert("a", T0 + MIN)), meal(T0 + H)); now = T0 + 2 * MIN; engine().sync()
        assertNull(phone.alarm)
        phone.allowed = true
        engine().sync()
        assertEquals(0, phone.shown)
        assertEquals(T0 + H, phone.alarm)
    }

    @Test fun readingInTheAppClearsTheShade() = runTest {
        server(); engine().sync()
        server(listOf(alert("a", T0 + MIN))); now = T0 + 2 * MIN; engine().sync()
        engine().onList(listOf(alert("a", T0 + MIN, read = true)))
        assertTrue(phone.shade.isEmpty())
    }

    @Test fun theClientReadsTheContractAndTellsAnOldServerFromNoServer() = runTest {
        var upcomingStatus = HttpStatusCode.OK
        val seen = mutableListOf<String>()
        val http = HttpClient(MockEngine { r ->
            seen += r.url.encodedPath + " " + r.headers["Authorization"]
            if (r.url.encodedPath.endsWith("/upcoming")) respond("""{"pushEnabled":true,"now":"2026-12-28T12:00:00.000Z","items":[{"key":"k","at":"2026-12-28T13:00:00.000Z","kind":"nutrition.mealReminder","params":{"meal":"lunch"},"link":"/nutrition","meal":"lunch","day":"2026-12-28"}]}""", upcomingStatus)
            else respond("""{"unread":1,"notifications":[{"id":"1","module":"printer","severity":"info","kind":"printer.finished","params":{"name":"A1"},"link":"/printer","readAt":null,"createdAt":"2026-12-28T11:00:00.000Z","key":null}]}""")
        })
        val client = NoticeClient(http, object : io.github.liavnegev.nexus.update.UpdateEnvironment {
            override suspend fun currentOrigin() = "http://192.0.2.10:3180"
            override fun token() = "tok"
        })
        val ok = client.fetch() as NoticeAnswer.Ok
        assertEquals("printer.finished", ok.list.single().kind)
        assertEquals(T0 + H, ok.upcoming.items.single().atMs)
        assertEquals(setOf("/api/v1/notifications Bearer tok", "/api/v1/notifications/upcoming Bearer tok"), seen.toSet())
        upcomingStatus = HttpStatusCode.NotFound
        assertEquals(NoticeAnswer.Nothing, client.fetch())
        upcomingStatus = HttpStatusCode.BadGateway
        assertEquals(NoticeAnswer.Unreachable, client.fetch())
    }
}
