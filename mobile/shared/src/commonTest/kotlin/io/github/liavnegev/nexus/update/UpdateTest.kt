package io.github.liavnegev.nexus.update

import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

class UpdateTest {
    private val sha = "a".repeat(64)
    private fun release(code: Int) =
        """{"versionCode":$code,"versionName":"0.2.$code","sha256":"$sha","size":1000,"publishedAt":"2026-12-19T10:00:00Z","notes":null}"""

    private fun checker(status: HttpStatusCode, body: String, seen: MutableList<String> = mutableListOf()) =
        UpdateChecker(HttpClient(MockEngine { req ->
            seen += req.url.toString()
            respond(body, status, headersOf(HttpHeaders.ContentType, "application/json"))
        }))

    @Test fun newerVersionIsAvailable() = runTest {
        val seen = mutableListOf<String>()
        val r = checker(HttpStatusCode.OK, release(105), seen).check("http://192.168.1.100:3080/", 104)
        assertEquals(105, assertIs<UpdateCheckResult.Available>(r).release.versionCode)
        assertEquals("http://192.168.1.100:3080/api/v1/mobile/app", seen.single())
    }

    @Test fun sameVersionIsUpToDate() = runTest {
        assertEquals(UpdateCheckResult.UpToDate, checker(HttpStatusCode.OK, release(104)).check("https://x", 104))
    }

    @Test fun olderServerVersionIsUpToDate() = runTest {
        assertEquals(UpdateCheckResult.UpToDate, checker(HttpStatusCode.OK, release(90)).check("https://x", 104))
    }

    @Test fun notFoundMeansNotPublished() = runTest {
        assertEquals(UpdateCheckResult.NotPublished, checker(HttpStatusCode.NotFound, "{}").check("https://x", 1))
    }

    @Test fun garbageIsAnError() = runTest {
        assertIs<UpdateCheckResult.Error>(checker(HttpStatusCode.OK, "<html>nope</html>").check("https://x", 1))
    }

    @Test fun serverErrorIsAnError() = runTest {
        assertIs<UpdateCheckResult.Error>(checker(HttpStatusCode.InternalServerError, "").check("https://x", 1))
    }

    @Test fun bogusReleaseIsRejected() = runTest {
        val bad = """{"versionCode":9,"versionName":"x","sha256":"short","size":5,"publishedAt":""}"""
        assertIs<UpdateCheckResult.Error>(checker(HttpStatusCode.OK, bad).check("https://x", 1))
    }

    @Test fun sha256KnownVectors() {
        assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", Sha256.hex(ByteArray(0)))
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", Sha256.hex("abc".encodeToByteArray()))
        assertEquals(
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
            Sha256.hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq".encodeToByteArray()),
        )
    }

    @Test fun sha256StreamingMatchesOneShot() {
        val data = ByteArray(10_000) { (it * 31).toByte() }
        val s = Sha256()
        var i = 0
        while (i < data.size) { val n = minOf(777, data.size - i); s.update(data, i, n); i += n }
        assertEquals(Sha256.hex(data), s.hexDigest())
        // million 'a' reference
        val m = Sha256(); val chunk = ByteArray(1000) { 'a'.code.toByte() }
        repeat(1000) { m.update(chunk) }
        assertEquals("cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0", m.hexDigest())
    }

    @Test fun sha256MatchIgnoresCaseAndSpace() {
        assertEquals(true, sha256Matches("ABCDEF", " abcdef\n"))
        assertEquals(false, sha256Matches("abc", "abd"))
    }
}
