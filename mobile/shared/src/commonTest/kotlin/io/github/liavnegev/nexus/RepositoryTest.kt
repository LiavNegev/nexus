package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.HealthCheck
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.data.ResponseCache
import io.github.liavnegev.nexus.data.UnauthorizedException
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

private const val SPACES = """{"spaces":[{"id":"s1","name":"Home","icon":null,"sortOrder":0,"currentVersion":2,"updatedAt":"2026-12-01T10:00:00Z"}]}"""

class RepositoryTest {
    private fun repo(engine: MockEngine, token: String? = "tok", onUnauthorized: () -> Unit = {}, store: FakeStore = FakeStore(), now: () -> Long = { 42L }) =
        Repository("http://192.0.2.10:3180", ResponseCache(store, "s", now), onUnauthorized, { token }, engine)

    @Test fun sendsBearerAndCachesSuccess() = runTest {
        var seen: HttpRequestData? = null
        val store = FakeStore()
        val r = repo(MockEngine { req -> seen = req; respond(SPACES, HttpStatusCode.OK, JSON_HEADERS) }, store = store)
        val loaded = r.spaces()
        assertEquals("Bearer tok", seen!!.headers[HttpHeaders.Authorization])
        assertEquals("/api/v1/spaces", seen.url.encodedPath)
        assertNull(loaded.offlineSinceMs)
        assertEquals("Home", loaded.value.spaces.single().name)
        assertNotNull(ResponseCache(store, "s") { 0 }.get("spaces"))
    }

    @Test fun fallsBackToCacheWhenNetworkFails() = runTest {
        val store = FakeStore()
        var online = true
        var now = 100L
        val r = repo(MockEngine { if (online) respond(SPACES, HttpStatusCode.OK, JSON_HEADERS) else throw IOException("no route") }, store = store, now = { now })
        r.spaces()
        online = false; now = 999L
        val offline = r.spaces()
        assertEquals(100L, offline.offlineSinceMs) // "last updated" = when the data was fetched, not now
        assertEquals("Home", offline.value.spaces.single().name)
    }

    @Test fun serverErrorFallsBackButNotFoundDoesNot() = runTest {
        var status = HttpStatusCode.OK
        val r = repo(MockEngine { if (status == HttpStatusCode.OK) respond(SPACES, status, JSON_HEADERS) else respondError(status) })
        r.spaces()
        status = HttpStatusCode.BadGateway
        assertNotNull(r.spaces().offlineSinceMs)
        status = HttpStatusCode.NotFound
        assertEquals(404, assertFailsWith<ApiException> { r.spaces() }.status)
    }

    @Test fun noCacheAndNoNetworkThrows() = runTest {
        val r = repo(MockEngine { throw IOException("down") })
        assertFailsWith<Exception> { r.spaces() }
    }

    @Test fun unauthorizedClearsViaCallbackAndDoesNotServeCache() = runTest {
        var cleared = 0
        var status = HttpStatusCode.OK
        val r = repo(MockEngine { if (status == HttpStatusCode.OK) respond(SPACES, status, JSON_HEADERS) else respond("""{"error":"unauthorized"}""", status, JSON_HEADERS) }, onUnauthorized = { cleared++ })
        r.spaces()
        status = HttpStatusCode.Unauthorized
        assertFailsWith<UnauthorizedException> { r.spaces() }
        assertEquals(1, cleared)
    }

    @Test fun exchangeCodeSendsContractBody() = runTest {
        var body = ""
        var path = ""
        val engine = MockEngine { req ->
            path = req.url.encodedPath
            body = req.body.toString().let { (req.body as io.ktor.http.content.TextContent).text }
            respond(
                """{"access_token":"abc","token_type":"Bearer","expires_at":"2027-01-01T00:00:00Z","user":{"id":"u","name":"N","email":"n@x.io","role":"member","createdAt":"2026-01-01T00:00:00Z"}}""",
                HttpStatusCode.OK, JSON_HEADERS,
            )
        }
        val t = repo(engine, token = null).exchangeCode("c".repeat(30), "v".repeat(43))
        assertEquals("abc", t.accessToken)
        assertEquals("/api/v1/auth/mobile/token", path)
        for (needle in listOf("\"grant_type\":\"authorization_code\"", "\"client_id\":\"nexus-android\"", "\"redirect_uri\":\"nexus://auth\"", "\"code_verifier\":\"" + "v".repeat(43) + "\"")) {
            assertTrue(body.replace(" ", "").replace("\n", "").contains(needle), "body should contain $needle but was $body")
        }
    }

    @Test fun shoppingPatchUsesInstanceQuery() = runTest {
        var url = ""; var method = ""
        val r = repo(MockEngine { req -> url = req.url.toString(); method = req.method.value; respond("""{"items":[],"categories":[]}""", HttpStatusCode.OK, JSON_HEADERS) })
        r.setShoppingState("22222222-2222-4222-8222-222222222222", "item-1", "in_cart")
        assertEquals("PATCH", method)
        assertEquals("http://192.0.2.10:3180/api/v1/shopping/items/item-1?instance=22222222-2222-4222-8222-222222222222", url)
    }

    @Test fun healthCheck() = runTest {
        assertEquals(HealthCheck.Ok, Repository.checkHealth("http://h", MockEngine { respond("""{"status":"ok"}""", HttpStatusCode.OK, JSON_HEADERS) }))
        assertEquals(HealthCheck.NotNexus, Repository.checkHealth("http://h", MockEngine { respond("<html></html>", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "text/html")) }))
        assertEquals(HealthCheck.NotNexus, Repository.checkHealth("http://h", MockEngine { respondError(HttpStatusCode.NotFound) }))
        assertEquals(HealthCheck.Unreachable, Repository.checkHealth("http://h", MockEngine { throw IOException("refused") }))
    }
}
