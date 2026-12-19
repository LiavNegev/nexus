package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.data.ConnectionManager
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import kotlinx.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private val LAN = "http://192.168.1.100:3080"
private val TS = "http://100.64.0.5:3080"

/** Probe timeouts are real time: MockEngine answers on another thread, so virtual time must not skip ahead of it. */
internal fun realTime(body: suspend () -> Unit) = runTest { withContext(Dispatchers.Default) { body() } }

class ConnectionManagerTest {
    private fun engine(down: MutableSet<String>, notNexus: Set<String> = emptySet()) = MockEngine { req ->
        val host = req.url.host
        when {
            host in down -> throw IOException("no route")
            host in notNexus -> respond("<html></html>", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "text/html"))
            else -> respond("""{"status":"ok"}""", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
        }
    }

    @Test fun startsOnTheFirstAddressBeforeAnyProbe() {
        assertEquals(LAN, ConnectionManager(listOf(LAN, TS)).activeOrigin)
        assertNull(ConnectionManager(emptyList()).activeOrigin)
    }

    @Test fun picksTheAddressThatAnswers() = realTime {
        val c = ConnectionManager(listOf(LAN, TS), engine(mutableSetOf("192.168.1.100")))
        assertEquals(TS, c.probe())
        assertEquals(TS, c.activeOrigin)
        assertEquals(false, c.reachable[LAN]); assertEquals(true, c.reachable[TS])
    }

    @Test fun ignoresAnAddressThatAnswersButIsNotNexus() = realTime {
        val c = ConnectionManager(listOf(LAN, TS), engine(mutableSetOf(), notNexus = setOf("192.168.1.100")))
        assertEquals(TS, c.probe())
    }

    @Test fun keepsTheCurrentAddressWhenNothingAnswers() = realTime {
        val c = ConnectionManager(listOf(LAN, TS), engine(mutableSetOf("192.168.1.100", "100.64.0.5")))
        assertNull(c.probe())
        assertEquals(LAN, c.activeOrigin)
        assertEquals(false, c.reachable[TS])
    }

    @Test fun reprobeSwitchesWhenTheNetworkChanges() = realTime {
        val down = mutableSetOf<String>()
        val c = ConnectionManager(listOf(LAN, TS), engine(down))
        assertEquals(LAN, c.probe())
        down += "192.168.1.100" // left the home Wi-Fi
        assertEquals(TS, c.probe())
        down.clear(); down += "100.64.0.5" // back home, Tailscale off
        assertEquals(LAN, c.probe())
        assertEquals(LAN, c.activeOrigin)
    }

    @Test fun neverProbesCleartextToAPublicHost() = realTime {
        val seen = mutableListOf<String>()
        val e = MockEngine { req -> seen += req.url.host; respond("""{"status":"ok"}""", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json")) }
        val c = ConnectionManager(listOf("http://example.com"), e)
        assertNull(c.probe())
        assertEquals(emptyList(), seen)
    }

    @Test fun removingTheActiveAddressMovesToAnother() {
        val c = ConnectionManager(listOf(LAN, TS))
        c.setOrigins(listOf(TS))
        assertEquals(TS, c.activeOrigin)
    }
}
