package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.data.ServerUrl
import io.github.liavnegev.nexus.data.ServerUrlResult
import kotlin.test.Test
import kotlin.test.assertEquals

class ServerUrlTest {
    private fun n(s: String, cleartext: Boolean = false) = ServerUrl.normalize(s, cleartext)

    @Test fun acceptsHttpsAndNormalises() {
        assertEquals(ServerUrlResult.Ok("https://nexus.example.ts.net"), n("  https://nexus.example.ts.net/ "))
        assertEquals(ServerUrlResult.Ok("https://nexus.example.ts.net"), n("nexus.example.ts.net"))
        assertEquals(ServerUrlResult.Ok("https://host:8443"), n("HTTPS://host:8443"))
    }

    @Test fun cleartextOnlyWhenAllowed() {
        assertEquals(ServerUrlResult.CleartextNotAllowed, n("http://192.0.2.10:3180"))
        assertEquals(ServerUrlResult.Ok("http://192.0.2.10:3180"), n("http://192.0.2.10:3180", cleartext = true))
    }

    @Test fun rejectsGarbage() {
        listOf("", "   ", "ftp://host", "https://", "https://host/path", "https://host:99999", "https://host:abc", "https://us er@host", "https://ho st", "https://user@host").forEach {
            assertEquals(ServerUrlResult.Invalid, n(it, true), "should reject '$it'")
        }
    }

    @Test fun ipv6() {
        assertEquals(ServerUrlResult.Ok("https://[fd7a::1]:3180"), n("https://[fd7a::1]:3180"))
    }
}
