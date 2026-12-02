package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.auth.AuthCallback
import io.github.liavnegev.nexus.auth.Pkce
import io.github.liavnegev.nexus.auth.Sha256
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PkceTest {
    @Test
    fun rfc7636AppendixBVector() {
        val verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", Pkce.challenge(verifier))
    }

    @Test
    fun sha256KnownVectors() {
        fun hex(b: ByteArray) = b.joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
        assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", hex(Sha256.digest(ByteArray(0))))
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", hex(Sha256.digest("abc".encodeToByteArray())))
        // 56 bytes: forces the padding to spill into a second block.
        assertEquals(
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
            hex(Sha256.digest("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq".encodeToByteArray())),
        )
        assertEquals(
            "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0",
            hex(Sha256.digest(ByteArray(1_000_000) { 'a'.code.toByte() })),
        )
    }

    @Test
    fun verifierIsValidPerRfc() {
        var n = 0
        val v = Pkce.newVerifier { size -> ByteArray(size) { (it * 7 + n++).toByte() } }
        assertEquals(43, v.length)
        assertTrue(v.all { it.isLetterOrDigit() || it in "-._~" })
        assertNotEquals(Pkce.newState { ByteArray(it) { 1 } }, Pkce.newState { ByteArray(it) { 2 } })
    }

    @Test
    fun authorizeUrlMatchesContract() {
        val url = Pkce.authorizeUrl("http://192.0.2.10:3180/", "CHAL", "STATE")
        assertEquals(
            "http://192.0.2.10:3180/oauth/mobile/authorize?response_type=code&client_id=nexus-android" +
                "&redirect_uri=nexus%3A%2F%2Fauth&code_challenge=CHAL&code_challenge_method=S256&state=STATE",
            url,
        )
    }

    @Test
    fun callbackParsing() {
        val cb = AuthCallback.parse("nexus://auth?code=abc%20def&state=xyz")
        assertEquals("abc def", cb?.code)
        assertEquals("xyz", cb?.state)
        assertEquals("access_denied", AuthCallback.parse("nexus://auth?error=access_denied")?.error)
        assertNull(AuthCallback.parse("https://evil.example/auth?code=1"))
    }
}
