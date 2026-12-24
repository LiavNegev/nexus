package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.api.models.ContainerUpdate
import io.github.liavnegev.nexus.api.models.ServerJob
import io.github.liavnegev.nexus.api.models.ServerJobDetail
import io.github.liavnegev.nexus.api.models.UpdateBlockReason
import io.github.liavnegev.nexus.api.models.UpdateStatus
import io.github.liavnegev.nexus.api.models.UpdateWarning
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.data.ResponseCache
import io.github.liavnegev.nexus.data.repo.HistoryPoint
import io.github.liavnegev.nexus.data.repo.JobStart
import io.github.liavnegev.nexus.data.repo.LiveClock
import io.github.liavnegev.nexus.data.repo.LiveStatus
import io.github.liavnegev.nexus.data.repo.PowerAction
import io.github.liavnegev.nexus.data.repo.ServerControlRepository
import io.github.liavnegev.nexus.data.repo.ServerJobTracker
import io.github.liavnegev.nexus.data.repo.ServerRepository
import io.github.liavnegev.nexus.data.repo.SseEvent
import io.github.liavnegev.nexus.data.repo.mergeLive
import io.github.liavnegev.nexus.data.repo.parseConflict
import io.github.liavnegev.nexus.data.repo.parseLiveEvent
import io.github.liavnegev.nexus.data.repo.updatableAtOnce
import io.github.liavnegev.nexus.data.repo.versionChange
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.respondError
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.OutgoingContent
import io.ktor.http.content.TextContent
import io.ktor.http.headersOf
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import kotlinx.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val JSON = headersOf(HttpHeaders.ContentType, "application/json")
private const val ID = "7b0c1f6e-0000-4000-8000-000000000001"

private fun job(status: ServerJob.Status, id: String = ID, kind: ServerJob.Kind = ServerJob.Kind.COMPONENT_UPDATE) =
    ServerJob(id, kind, "nexus", status, null, null, null, "2026-12-24T10:00:00Z", null, emptyList())

private fun update(name: String, status: UpdateStatus = UpdateStatus.AVAILABLE, blocked: UpdateBlockReason? = null, warnings: List<UpdateWarning> = emptyList()) =
    ContainerUpdate(name, null, "img", status, "1", "2", blocked, warnings)

@OptIn(ExperimentalCoroutinesApi::class)
class ServerControlTest {
    private fun repo(engine: MockEngine) = Repository("http://192.0.2.10:3180", ResponseCache(FakeStore(), "s") { 1L }, {}, { "tok" }, engine) { 1L }

    // ---- starting a job ----

    @Test fun conflictsKeepTheirDetails() {
        assertEquals(JobStart.Busy(ID), parseConflict("""{"error":"busy","jobId":"$ID"}"""))
        assertEquals(JobStart.Blocked("database_major"), parseConflict("""{"error":"blocked","reason":"database_major"}"""))
        assertEquals(JobStart.NeedsAcceptance(listOf(UpdateWarning.BACKUP_INCOMPLETE)), parseConflict("""{"error":"warnings_not_accepted","warnings":["backup_incomplete"]}"""))
        assertEquals(JobStart.UpToDate, parseConflict("""{"error":"up_to_date"}"""))
        assertNull(parseConflict("<html>"))
    }

    @Test fun startsAContainerUpdateWithTheAcceptedWarnings() = runTest {
        var path = ""; var body = ""
        val api = ServerControlRepository(repo(MockEngine { r ->
            path = r.url.encodedPath
            body = (r.body as? TextContent)?.text ?: (r.body as OutgoingContent.ByteArrayContent).bytes().decodeToString()
            respond("""{"jobId":"$ID"}""", HttpStatusCode.Accepted, JSON)
        }))
        assertEquals(JobStart.Started(ID), api.updateContainer("my-app_1", listOf(UpdateWarning.COMPOSE_CHANGED)))
        assertEquals("/api/v1/server/updates/containers/my-app_1", path)
        assertEquals("""{"acceptWarnings":["compose_changed"]}""", body)
    }

    @Test fun busyAttachesInsteadOfFailingAndAWrongPasswordFails() = runTest {
        val busy = ServerControlRepository(repo(MockEngine { respond("""{"error":"busy","jobId":"$ID"}""", HttpStatusCode.Conflict, JSON) }))
        assertEquals(JobStart.Busy(ID), busy.installDebian())
        val wrong = ServerControlRepository(repo(MockEngine { respond("""{"error":"wrong_password"}""", HttpStatusCode.Forbidden, JSON) }))
        assertEquals("wrong_password", assertFailsWith<ApiException> { wrong.power(PowerAction.Reboot, "x") }.code)
    }

    @Test fun updateAllTakesOnlyTheSafeOnes() {
        val list = listOf(
            update("ok"), update("current", UpdateStatus.CURRENT), update("db", blocked = UpdateBlockReason.DATABASE_MAJOR),
            update("warned", warnings = listOf(UpdateWarning.COMPOSE_CHANGED)),
        )
        assertEquals(listOf("ok"), updatableAtOnce(list).map { it.name })
    }

    @Test fun versionsThatSayNothingAreNotShown() {
        assertEquals("1.2 → 1.3", versionChange("1.2", "1.3"))
        assertNull(versionChange("latest", "latest"))
        assertNull(versionChange("1.2", null))
    }

    // ---- following a job ----

    private class Saved(var id: String? = null)

    private fun TestScope.tracker(saved: Saved = Saved(), back: () -> Unit = {}, finished: (ServerJob) -> Unit = {}, fetch: suspend (String, Long) -> ServerJobDetail) =
        ServerJobTracker(fetch, saved.id, { saved.id = it }, { currentTime }, back, finished)

    @Test fun readsTheLogByOffsetToTheEnd() = runTest {
        val offsets = ArrayList<Long>()
        val finished = ArrayList<ServerJob.Status>()
        val t = tracker(finished = { finished += it.status }) { _, after ->
            offsets += after
            when (after) {
                0L -> ServerJobDetail(job(ServerJob.Status.RUNNING), "one\n", 4)
                4L -> ServerJobDetail(job(ServerJob.Status.SUCCEEDED), "two\n", 8)
                else -> ServerJobDetail(job(ServerJob.Status.SUCCEEDED), "", 8)
            }
        }
        t.attach(ID)
        assertTrue(t.active)
        t.follow()
        assertEquals(listOf(0L, 4L, 8L), offsets)
        assertEquals("one\ntwo\n", t.log)
        assertEquals(listOf(ServerJob.Status.SUCCEEDED), finished)
        assertFalse(t.active)
    }

    @Test fun anOutageOfTenMinutesIsNotAnError() = runTest {
        var backs = 0
        var sawReconnecting = false
        lateinit var t: ServerJobTracker
        t = tracker(back = { backs++ }) { _, _ ->
            if (currentTime < 2_000) ServerJobDetail(job(ServerJob.Status.RUNNING), "", 0)
            else if (currentTime < 11 * 60_000) { if (t.reconnecting) sawReconnecting = true; if (currentTime % 2 == 0L) throw IOException("down") else throw ApiException(502) }
            else ServerJobDetail(job(ServerJob.Status.SUCCEEDED), "", 0)
        }
        t.attach(ID); t.follow()
        assertTrue(sawReconnecting)
        assertEquals(1, backs)
        assertEquals(ServerJob.Status.SUCCEEDED, t.job?.status)
        assertFalse(t.reconnecting)
    }

    @Test fun givesUpAfterTwentyMinutesAndCanTryAgain() = runTest {
        var up = false
        val t = tracker { _, _ -> if (up) ServerJobDetail(job(ServerJob.Status.INTERRUPTED), "", 0) else throw IOException("down") }
        t.attach(ID); t.follow()
        assertTrue(t.gaveUp)
        assertTrue(currentTime >= ServerJobTracker.GIVE_UP_MS)
        up = true
        t.retry(); t.follow()
        assertEquals(ServerJob.Status.INTERRUPTED, t.job?.status)
    }

    @Test fun theJobSurvivesARestartOfTheApp() = runTest {
        val saved = Saved()
        tracker(saved) { _, _ -> throw IOException() }.attach(ID)
        assertEquals(ID, saved.id)
        val again = tracker(saved) { _, _ -> ServerJobDetail(job(ServerJob.Status.ROLLED_BACK), "", 0) }
        assertEquals(ID, again.jobId)
        again.follow()
        assertEquals(ServerJob.Status.ROLLED_BACK, again.job?.status)
        again.dismiss()
        assertNull(saved.id)
        again.seen(job(ServerJob.Status.RUNNING)) // an old answer must not bring it back
        assertNull(again.jobId)
    }

    @Test fun aJobTheServerForgotIsDropped() = runTest {
        val t = tracker(Saved(ID)) { _, _ -> throw ApiException(404) }
        t.follow()
        assertNull(t.jobId)
        t.seen(job(ServerJob.Status.RUNNING, id = "other"))
        assertEquals("other", t.jobId)
    }

    // ---- live charts ----

    @Test fun parsesLiveEvents() {
        assertEquals(listOf(HistoryPoint(5, 1.5, 2.0)), parseLiveEvent(SseEvent("sample", """{"t":5,"cpu":1.5,"mem":2}""")))
        assertEquals(emptyList(), parseLiveEvent(SseEvent("history", """{"points":[]}""")))
        assertEquals(listOf(HistoryPoint(5, null, 2.0)), parseLiveEvent(SseEvent("history", """{"points":[{"t":5,"cpu":null,"mem":2}]}""")))
        assertNull(parseLiveEvent(SseEvent("other", "{}")))
        assertNull(parseLiveEvent(SseEvent("sample", "nope")))
    }

    @Test fun mergesWhatAReconnectSendsAgain() {
        val old = listOf(HistoryPoint(1_000, 1.0), HistoryPoint(3_000, 2.0))
        val merged = mergeLive(old, listOf(HistoryPoint(3_000, 2.0), HistoryPoint(5_000, 3.0)))
        assertEquals(listOf(1_000L, 3_000L, 5_000L), merged.map { it.t })
        assertEquals(listOf(9_000L), mergeLive(old, listOf(HistoryPoint(9_000)), keepMs = 1_000).map { it.t })
    }

    @Test fun liveClockRunsSmoothlyBehindTheNewestSample() {
        val c = LiveClock(delayMs = 3_000)
        assertEquals(0L, c.frame(100))
        c.onSample(1_000_000) // the server's clock has nothing to do with the phone's frame clock
        var last = c.frame(100)
        assertEquals(997_000L, last)
        for (frame in 1..300) { // 5 seconds of frames; samples arrive every 2 s, each a little late
            val now = 100L + frame * 16
            if (frame % 125 == 0) c.onSample(1_000_000L + frame * 16 - 150)
            val next = c.frame(now)
            assertTrue(next - last in 15..17, "step ${next - last}")
            last = next
        }
        c.reset(); c.onSample(5_000_000)
        assertEquals(4_997_000L, c.frame(5_000)) // far off: applied at once
    }

    @Test fun readsTheLiveStreamAndStopsWhenRefused() = runTest {
        var calls = 0
        val points = ArrayList<Long>()
        val states = ArrayList<LiveStatus>()
        val engine = MockEngine { r ->
            assertEquals("/api/v1/server/live", r.url.encodedPath)
            if (calls++ == 0) respond(
                "event: history\ndata: {\"points\":[{\"t\":1,\"cpu\":1,\"mem\":1}]}\n\n: ping\n\nevent: sample\ndata: {\"t\":2,\"cpu\":1,\"mem\":1}\n\n",
                HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "text/event-stream"),
            ) else respondError(HttpStatusCode.Forbidden)
        }
        ServerRepository(repo(engine)).live(null, { states += it }, { p -> points += p.map { it.t } })
        assertEquals(listOf(1L, 2L), points)
        assertEquals(listOf(LiveStatus.Connecting, LiveStatus.Live, LiveStatus.Reconnecting, LiveStatus.Unavailable), states)
    }
}
