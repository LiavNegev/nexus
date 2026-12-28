package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.api.models.BriefModule
import io.github.liavnegev.nexus.api.models.RegistrationMode
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.ConnectionManager
import io.github.liavnegev.nexus.data.HealthCheck
import io.github.liavnegev.nexus.data.LoginOutcome
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.data.ResponseCache
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.PreferencesRepository
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.respondError
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.ktor.utils.io.ByteReadChannel
import kotlinx.coroutines.test.runTest
import kotlinx.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val JSON_HEADERS = headersOf(HttpHeaders.ContentType, "application/json")


class RepositoryTest {
    private fun repo(engine: MockEngine, token: String? = "tok", onUnauthorized: () -> Unit = {}, store: FakeStore = FakeStore(), now: () -> Long = { 42L }) =
        Repository("http://192.0.2.10:3180", ResponseCache(store, "s", now), onUnauthorized, { token }, engine, now)

    @Test fun sendsBearerAndCachesSuccess() = runTest {
        var seen: HttpRequestData? = null
        val store = FakeStore()
        val r = repo(MockEngine { req -> seen = req; respond(ME, HttpStatusCode.OK, JSON_HEADERS) }, store = store)
        val loaded = r.me()
        assertEquals("Bearer tok", seen!!.headers[HttpHeaders.Authorization])
        assertEquals("/api/v1/me", seen.url.encodedPath)
        assertNull(loaded.offlineSinceMs)
        assertEquals("Liav", loaded.value.user.name)
        assertNotNull(ResponseCache(store, "s") { 0 }.get("me"))
    }

    @Test fun aRefreshWaitsForTheSettingsPagesReadsToo() = runTest {
        // The page loader stays while inFlight > 0; these two reads do not go through the cache.
        val waiting = mutableListOf<Int>()
        lateinit var r: Repository
        r = repo(MockEngine { waiting += r.inFlight; respondError(HttpStatusCode.InternalServerError) })
        val settings = PreferencesRepository(r)
        assertFailsWith<ApiException> { settings.navigation() }
        assertFailsWith<ApiException> { settings.notifications() }
        assertEquals(listOf(1, 1), waiting)
        assertEquals(0, r.inFlight) // a failed read never keeps the loader
    }

    @Test fun fallsBackToCacheWhenNetworkFails() = runTest {
        val store = FakeStore()
        var online = true
        var now = 100L
        val r = repo(MockEngine { if (online) respond(ME, HttpStatusCode.OK, JSON_HEADERS) else throw IOException("no route") }, store = store, now = { now })
        r.me()
        online = false; now = 999L
        val offline = r.me()
        assertEquals(100L, offline.offlineSinceMs) // "last updated" = when the data was fetched, not now
        assertEquals("Liav", offline.value.user.name)
    }

    @Test fun serverErrorFallsBackButNotFoundDoesNot() = runTest {
        var status = HttpStatusCode.OK
        val r = repo(MockEngine { if (status == HttpStatusCode.OK) respond(ME, status, JSON_HEADERS) else respondError(status) })
        r.me()
        status = HttpStatusCode.BadGateway
        assertNotNull(r.me().offlineSinceMs)
        status = HttpStatusCode.NotFound
        r.tryOnline() // a 502 marks the server out of reach; the next read waits for a retry
        assertEquals(404, assertFailsWith<ApiException> { r.me() }.status)
    }

    // ---- in-memory answers (instant screens) ----

    @Test fun screenEntryServesFreshAnswerFromMemory() = runTest {
        var calls = 0
        var now = 1_000L
        val r = repo(MockEngine { calls++; respond(ME, HttpStatusCode.OK, JSON_HEADERS) }, now = { now })
        r.me()
        assertEquals(1, calls)
        now += 60_000; r.markEntry()
        assertEquals("Liav", r.me().value.user.name)
        assertEquals(1, calls) // opened a screen: no request
        now += Repository.ENTRY_WINDOW_MS + 1
        r.me()
        assertEquals(2, calls) // a later read (poll, pull to refresh) asks the server
    }

    @Test fun aRefreshRightAfterOpeningAScreenAsksTheServer() = runTest {
        var calls = 0
        val r = repo(MockEngine { calls++; respond(ME, HttpStatusCode.OK, JSON_HEADERS) })
        r.me(); r.markEntry()
        r.tryOnline() // what every refresh does first
        r.me()
        assertEquals(2, calls)
    }

    @Test fun trackedLoadsCountAsInFlightEvenWhenTheyFail() = runTest {
        val r = repo(MockEngine { respondError(HttpStatusCode.InternalServerError) })
        r.tracked { assertEquals(1, r.inFlight) }
        assertFailsWith<IllegalStateException> { r.tracked { error("x") } }
        assertEquals(0, r.inFlight)
    }

    @Test fun oldAnswerIsNotServedOnEntry() = runTest {
        var calls = 0
        var now = 1_000L
        val r = repo(MockEngine { calls++; respond(ME, HttpStatusCode.OK, JSON_HEADERS) }, now = { now })
        r.me()
        now += Repository.FRESH_MS + 1; r.markEntry()
        r.me()
        assertEquals(2, calls)
    }

    @Test fun aWriteDropsMemory() = runTest {
        var calls = 0
        val r = repo(MockEngine { req -> if (req.method.value == "GET") calls++; respond(ME, HttpStatusCode.OK, JSON_HEADERS) })
        r.me()
        r.revoke() // any POST/PATCH/PUT/DELETE
        r.markEntry()
        r.me()
        assertEquals(2, calls)
    }

    @Test fun signOutClearsMemory() = runTest {
        var calls = 0
        val r = repo(MockEngine { calls++; respond(ME, HttpStatusCode.OK, JSON_HEADERS) })
        r.me()
        r.clearMemory(); r.markEntry()
        r.me()
        assertEquals(2, calls)
    }

    @Test fun offlineServesSavedDataAtOnceUntilRetried() = runTest {
        var calls = 0
        var online = true
        val r = repo(MockEngine { calls++; if (online) respond(ME, HttpStatusCode.OK, JSON_HEADERS) else throw IOException("no route") })
        r.me()
        online = false
        r.me() // fails, falls back, marks offline
        assertTrue(r.offline)
        val before = calls
        assertEquals("Liav", r.me().value.user.name)
        assertEquals(before, calls) // no request while offline
        online = true
        r.tryOnline()
        assertNull(r.me().offlineSinceMs)
        assertTrue(!r.offline)
    }

    @Test fun noCacheAndNoNetworkThrows() = runTest {
        val r = repo(MockEngine { throw IOException("down") })
        assertFailsWith<Exception> { r.me() }
    }

    @Test fun unauthorizedClearsViaCallbackAndDoesNotServeCache() = runTest {
        var cleared = 0
        var status = HttpStatusCode.OK
        val r = repo(MockEngine { if (status == HttpStatusCode.OK) respond(ME, status, JSON_HEADERS) else respond("""{"error":"unauthorized"}""", status, JSON_HEADERS) }, onUnauthorized = { cleared++ })
        r.me()
        status = HttpStatusCode.Unauthorized
        assertFailsWith<UnauthorizedException> { r.me() }
        assertEquals(1, cleared)
    }

    private val TOKEN_BODY = """{"two_factor_required":false,"access_token":"abc","token_type":"Bearer","expires_at":"2027-01-01T00:00:00Z","user":{"id":"u","name":"N","email":"n@x.io","role":"member","createdAt":"2026-01-01T00:00:00Z"}}"""

    @Test fun mobileLoginSendsContractBodyAndReturnsToken() = runTest {
        var body = ""
        var path = ""
        val engine = MockEngine { req ->
            path = req.url.encodedPath
            body = (req.body as io.ktor.http.content.TextContent).text
            respond(TOKEN_BODY, HttpStatusCode.OK, JSON_HEADERS)
        }
        val t = repo(engine, token = null).mobileLogin("n@x.io", "pw")
        assertEquals(LoginOutcome.Token("abc", "N"), t)
        assertEquals("/api/v1/auth/mobile/login", path)
        for (needle in listOf("\"email\":\"n@x.io\"", "\"password\":\"pw\"", "\"client_id\":\"nexus-android\"")) {
            assertTrue(body.replace(" ", "").contains(needle), "body should contain $needle but was $body")
        }
    }

    @Test fun mobileLoginReturnsChallengeAndTwoFactorSendsIt() = runTest {
        var body = ""
        val engine = MockEngine { req ->
            if (req.url.encodedPath.endsWith("/two-factor")) {
                body = (req.body as io.ktor.http.content.TextContent).text
                respond("""{"access_token":"abc","token_type":"Bearer","expires_at":"2027-01-01T00:00:00Z","user":{"id":"u","name":"N","email":"n@x.io","role":"member","createdAt":"2026-01-01T00:00:00Z"}}""", HttpStatusCode.OK, JSON_HEADERS)
            } else respond("""{"two_factor_required":true,"challenge":"ch1"}""", HttpStatusCode.OK, JSON_HEADERS)
        }
        val r = repo(engine, token = null)
        assertEquals(LoginOutcome.TwoFactor("ch1"), r.mobileLogin("n@x.io", "pw"))
        assertEquals("abc", r.mobileLoginTwoFactor("ch1", backupCode = "ABCD-1234").accessToken)
        assertTrue("\"backup_code\":\"ABCD-1234\"" in body.replace(" ", "") && "\"challenge\":\"ch1\"" in body.replace(" ", ""), body)
    }

    @Test fun loginErrorsCarryCodeAndRetryAfterWithoutTriggeringSignOut() = runTest {
        var cleared = 0
        val r = repo(MockEngine { respond("""{"error":"invalid_credentials"}""", HttpStatusCode.Unauthorized, JSON_HEADERS) }, token = null, onUnauthorized = { cleared++ })
        val e = assertFailsWith<ApiException> { r.mobileLogin("a", "b") }
        assertEquals(401, e.status); assertEquals("invalid_credentials", e.code); assertEquals(0, cleared)
        val r2 = repo(MockEngine { respond("""{"error":"rate_limited"}""", HttpStatusCode.TooManyRequests, headersOf(HttpHeaders.ContentType to listOf("application/json"), HttpHeaders.RetryAfter to listOf("42"))) }, token = null)
        assertEquals(42, assertFailsWith<ApiException> { r2.mobileLogin("a", "b") }.retryAfterSeconds)
    }

    @Test fun requestsFollowTheActiveOriginAndRetryOnceAfterANetworkError() = realTime {
        val hosts = mutableListOf<String>()
        val engine = MockEngine { req ->
            hosts += req.url.host
            // The LAN address stops answering; the Tailscale one is fine.
            if (req.url.host == "192.168.1.100") throw IOException("no route") else respond(if (req.url.encodedPath.endsWith("/health")) """{"status":"ok"}""" else ME, HttpStatusCode.OK, JSON_HEADERS)
        }
        val conn = ConnectionManager(listOf("http://192.168.1.100:3080", "http://100.64.0.5:3080"), engine)
        val r = Repository(conn, ResponseCache(FakeStore(), "k") { 1 }, {}, { "tok" }, engine)
        assertEquals("Liav", r.me().value.user.name)           // first try on the dead LAN address, retried on Tailscale
        assertEquals("http://100.64.0.5:3080", conn.activeOrigin)
        assertTrue(r.base.startsWith("http://100.64.0.5:3080/"))
        hosts.clear()
        r.me()
        assertEquals(listOf("100.64.0.5"), hosts)               // later calls go straight to the active address
    }

    @Test fun healthCheck() = runTest {
        assertEquals(HealthCheck.Ok, Repository.checkHealth("http://h", MockEngine { respond("""{"status":"ok"}""", HttpStatusCode.OK, JSON_HEADERS) }))
        assertEquals(HealthCheck.NotNexus, Repository.checkHealth("http://h", MockEngine { respond("<html></html>", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "text/html")) }))
        assertEquals(HealthCheck.NotNexus, Repository.checkHealth("http://h", MockEngine { respondError(HttpStatusCode.NotFound) }))
        assertEquals(HealthCheck.Unreachable, Repository.checkHealth("http://h", MockEngine { throw IOException("refused") }))
    }

    // ---- briefs and settings (ADR-020, ADR-021) ----

    private val BRIEF = """{"module":"finance","instanceId":null,"status":"ok","reason":null,"figures":[{"key":"balance","value":6352.4,"unit":"money","currency":"ILS"}],"items":[],"more":0,"updatedAt":null,"href":"/finance","refreshSeconds":300,"private":true,"detail":null}"""

    @Test fun briefTilesAndOneBriefWithInstance() = runTest {
        val paths = mutableListOf<String>()
        val r = repo(MockEngine { req ->
            paths += req.url.encodedPath + (req.url.parameters["instance"]?.let { "?instance=$it" } ?: "")
            if (req.url.encodedPath.endsWith("/briefs")) respond("""{"briefs":[{"module":"smartHome","kind":"link","instanceId":null,"href":"/smart-home","title":null,"sharedBy":null},{"module":"shopping","kind":"brief","instanceId":"i1","href":"/shopping?instance=i1","title":"Family","sharedBy":{"id":"u2","name":"Dana"}}]}""", HttpStatusCode.OK, JSON_HEADERS)
            else respond(BRIEF, HttpStatusCode.OK, JSON_HEADERS)
        })
        val tiles = r.briefTiles().value.briefs
        assertEquals("Dana", tiles[1].sharedBy?.name)
        val b = r.brief(BriefModule.FINANCE, "i1").value
        assertTrue(b.`private`)
        assertEquals(listOf("/api/v1/briefs", "/api/v1/briefs/finance?instance=i1"), paths)
    }

    @Test fun briefFallsBackToCacheWhenOffline() = runTest {
        var online = true
        val r = repo(MockEngine { if (online) respond(BRIEF, HttpStatusCode.OK, JSON_HEADERS) else throw IOException("down") })
        r.brief(BriefModule.FINANCE, null)
        online = false
        assertNotNull(r.brief(BriefModule.FINANCE, null).offlineSinceMs)
    }

    @Test fun passwordChangeReturnsTheNewToken() = runTest {
        var body = ""
        val r = repo(MockEngine { req ->
            body = (req.body as io.ktor.http.content.TextContent).text
            respond("", HttpStatusCode.NoContent, headersOf("set-auth-token", "new-token"))
        })
        assertEquals("new-token", r.changePassword("old-pass-123", "Correct-Horse-9"))
        assertTrue("\"newPassword\":\"Correct-Horse-9\"" in body)
    }

    @Test fun weakPasswordCarriesTheReasons() = runTest {
        val r = repo(MockEngine { respond("""{"error":"weak_password","reasons":["too_simple","common"]}""", HttpStatusCode.BadRequest, JSON_HEADERS) })
        val e = assertFailsWith<ApiException> { r.changePassword("a", "b") }
        assertEquals(400, e.status)
        assertEquals("weak_password", e.code)
        assertEquals(listOf("too_simple", "common"), e.reasons)
    }

    @Test fun profileSendsAnExplicitNullToRemoveTheUsername() = runTest {
        var body = ""
        val r = repo(MockEngine { req ->
            body = (req.body as io.ktor.http.content.OutgoingContent.ByteArrayContent).bytes().decodeToString()
            respond(ME, HttpStatusCode.OK, JSON_HEADERS)
        })
        r.updateProfile("Liav", null)
        assertTrue("\"username\":null" in body, body)
    }

    @Test fun usernameTakenIsAConflict() = runTest {
        val r = repo(MockEngine { respond("""{"error":"username_taken"}""", HttpStatusCode.Conflict, JSON_HEADERS) })
        val e = assertFailsWith<ApiException> { r.updateProfile("Liav", "liav") }
        assertEquals(409, e.status)
        assertEquals("username_taken", e.code)
    }

    @Test fun registrationModeIsPatchedAsAdmin() = runTest {
        var seen: HttpRequestData? = null
        val r = repo(MockEngine { req -> seen = req; respond("""{"registration":{"mode":"closed"}}""", HttpStatusCode.OK, JSON_HEADERS) })
        assertEquals(RegistrationMode.CLOSED, r.setRegistrationMode(RegistrationMode.CLOSED).registration.mode)
        assertEquals("/api/v1/admin/settings", seen!!.url.encodedPath)
        assertEquals("PATCH", seen.method.value)
    }

    @Test fun nonAdminGetsNotFoundNotACachedAnswer() = runTest {
        val r = repo(MockEngine { respond("""{"error":"not_found"}""", HttpStatusCode.NotFound, JSON_HEADERS) })
        assertEquals(404, assertFailsWith<ApiException> { r.adminSettings() }.status)
    }
}

private const val ME = """{"user":{"id":"u1","name":"Liav","email":"a@example.test","role":"admin","createdAt":"2026-01-01T00:00:00Z","locale":null,"theme":"system","username":null,"timeFormat":"24h","dateFormat":"dmy","weekStart":"sunday"},"features":{"googleLogin":false}}"""
