package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.data.ServerUrl
import io.github.liavnegev.nexus.data.ServerUrlResult
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ServerUrlTest {
    private fun n(s: String) = ServerUrl.normalize(s)
    private fun ok(vararg c: String) = ServerUrlResult.Ok(c.toList())

    @Test fun bareLanHostTriesHttpsThenHttp() {
        assertEquals(ok("https://192.168.1.100:3080", "http://192.168.1.100:3080"), n("192.168.1.100:3080"))
        assertEquals(ok("https://nas.local", "http://nas.local"), n(" NAS.local "))
    }

    @Test fun barePublicHostIsHttpsOnly() {
        assertEquals(ok("https://nexus.example.com"), n("nexus.example.com"))
        assertEquals(ok("https://8.8.8.8:8443"), n("8.8.8.8:8443"))
    }

    @Test fun typedSchemeIsTheOnlyCandidate() {
        assertEquals(ok("http://192.168.1.100:3080"), n("http://192.168.1.100:3080/"))
        assertEquals(ok("https://192.168.1.100"), n("HTTPS://192.168.1.100"))
        assertEquals(ok("https://nexus.example.ts.net"), n("  https://nexus.example.ts.net/ "))
    }

    @Test fun httpToPublicHostIsRefusedInEveryBuild() {
        assertEquals(ServerUrlResult.CleartextNotAllowed, n("http://nexus.example.com"))
        assertEquals(ServerUrlResult.CleartextNotAllowed, n("http://8.8.8.8:3080"))
        assertEquals(ServerUrlResult.CleartextNotAllowed, n("http://172.32.0.1")) // just outside 172.16/12
        assertEquals(ServerUrlResult.CleartextNotAllowed, n("http://100.128.0.1")) // just outside 100.64/10
    }

    @Test fun tailscaleAddresses() {
        assertEquals(ok("https://100.64.0.1:3080", "http://100.64.0.1:3080"), n("100.64.0.1:3080"))
        assertEquals(ok("http://100.127.255.254"), n("http://100.127.255.254"))
        assertEquals(ok("http://nexus.tail1234.ts.net:3080"), n("http://nexus.tail1234.ts.net:3080"))
    }

    @Test fun privateHostRules() {
        listOf("10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.9", "127.0.0.1", "localhost", "pi.lan", "x.home.arpa", "x.local", "[::1]", "[fd7a:115c::1]", "[fe80::1]", "[febf::1]")
            .forEach { assertTrue(ServerUrl.isPrivateHost(it), it) }
        listOf("8.8.8.8", "172.15.0.1", "192.169.0.1", "100.63.0.1", "example.com", "notlocal", "[2001:db8::1]", "[fec0::1]", "1.2.3")
            .forEach { assertFalse(ServerUrl.isPrivateHost(it), it) }
    }

    @Test fun portsAndIpv6Brackets() {
        assertEquals(ok("https://[fd7a::1]:3180", "http://[fd7a::1]:3180"), n("[fd7a::1]:3180"))
        assertEquals(ok("https://[2001:db8::1]:3180"), n("https://[2001:db8::1]:3180"))
        assertEquals(ServerUrlResult.CleartextNotAllowed, n("http://[2001:db8::1]"))
        assertEquals(ok("http://[::1]"), n("http://[::1]"))
    }

    @Test fun allowedOrigins() {
        assertTrue(ServerUrl.isAllowedOrigin("https://example.com"))
        assertTrue(ServerUrl.isAllowedOrigin("http://192.168.1.100:3080"))
        assertFalse(ServerUrl.isAllowedOrigin("http://example.com"))
        assertFalse(ServerUrl.isAllowedOrigin("ftp://192.168.1.1"))
    }

    @Test fun rejectsGarbage() {
        listOf("", "   ", "ftp://host", "https://", "https://host/path", "https://host:99999", "https://host:abc", "https://us er@host", "https://ho st", "https://user@host").forEach {
            assertEquals(ServerUrlResult.Invalid, n(it), "should reject '$it'")
        }
    }
}
