package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.auth.SignInError
import io.github.liavnegev.nexus.auth.SignInFlow
import io.github.liavnegev.nexus.auth.SignInStep
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.LoginOutcome
import kotlinx.coroutines.test.runTest
import kotlinx.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class SignInFlowTest {
    private val token = LoginOutcome.Token("tok", "Liav")

    private class Rig(
        var login: (String, String) -> LoginOutcome = { _, _ -> error("unexpected") },
        var twoFactor: (String, String?, String?) -> LoginOutcome.Token = { _, _, _ -> error("unexpected") },
    ) {
        val signedIn = mutableListOf<LoginOutcome.Token>()
        val flow = SignInFlow({ e, p -> login(e, p) }, { c, code, b -> twoFactor(c, code, b) }, { signedIn += it })
    }

    @Test fun serverWithoutAppSignInSaysUpdateTheServer() = runTest {
        // An old live server answers 404 for /auth/mobile/login: not a wrong password.
        val r = Rig(login = { _, _ -> throw ApiException(404, "not_found") })
        r.flow.submitPassword("a@b.c", "right-password")
        assertEquals(SignInError.ServerTooOld, r.flow.error)
        assertEquals(emptyList(), r.signedIn)
    }

    @Test fun passwordGivesToken() = runTest {
        val r = Rig(login = { e, p -> assertEquals("a@b.c", e); assertEquals("pw", p); token })
        r.flow.submitPassword(" a@b.c ", "pw")
        assertEquals(listOf(token), r.signedIn)
        assertEquals(SignInStep.Password, r.flow.step)
        assertNull(r.flow.error)
    }

    @Test fun passwordThenChallengeThenCode() = runTest {
        var seen: Triple<String, String?, String?>? = null
        val r = Rig(login = { _, _ -> LoginOutcome.TwoFactor("ch1") }, twoFactor = { c, code, b -> seen = Triple(c, code, b); token })
        r.flow.submitPassword("a", "b")
        assertEquals(SignInStep.Code, r.flow.step)
        assertEquals(emptyList(), r.signedIn)
        r.flow.submitCode("123456", null)
        assertEquals(Triple("ch1", "123456", null), seen)
        assertEquals(listOf(token), r.signedIn)
        assertEquals(SignInStep.Password, r.flow.step)
    }

    @Test fun backupCodeIsSentAsBackupCode() = runTest {
        var seen: Triple<String, String?, String?>? = null
        val r = Rig(login = { _, _ -> LoginOutcome.TwoFactor("ch1") }, twoFactor = { c, code, b -> seen = Triple(c, code, b); token })
        r.flow.submitPassword("a", "b")
        r.flow.submitCode(null, " AB12-CD34 ")
        assertEquals(Triple("ch1", null, "AB12-CD34"), seen)
    }

    @Test fun wrongPasswordAndWrongCode() = runTest {
        val r = Rig(login = { _, _ -> throw ApiException(401, "invalid_credentials") })
        r.flow.submitPassword("a", "b")
        assertEquals(SignInError.WrongCredentials, r.flow.error)
        r.login = { _, _ -> LoginOutcome.TwoFactor("ch1") }
        r.twoFactor = { _, _, _ -> throw ApiException(401, "invalid_code") }
        r.flow.submitPassword("a", "b")
        assertNull(r.flow.error)
        r.flow.submitCode("000000", null)
        assertEquals(SignInError.WrongCode, r.flow.error)
        assertEquals(SignInStep.Code, r.flow.step) // stays on the code step: the challenge allows several tries
    }

    @Test fun invalidChallengeResetsToPassword() = runTest {
        val r = Rig(login = { _, _ -> LoginOutcome.TwoFactor("ch1") }, twoFactor = { _, _, _ -> throw ApiException(400, "invalid_challenge") })
        r.flow.submitPassword("a", "b")
        r.flow.submitCode("123456", null)
        assertEquals(SignInStep.Password, r.flow.step)
        assertEquals(SignInError.Expired, r.flow.error)
        // A new password step starts clean and asks for a fresh challenge.
        r.flow.submitCode("123456", null)
        assertEquals(SignInError.Expired, r.flow.error)
    }

    @Test fun rateLimitAndNetwork() = runTest {
        val r = Rig(login = { _, _ -> throw ApiException(429, "rate_limited", retryAfterSeconds = 30) })
        r.flow.submitPassword("a", "b")
        assertEquals(SignInError.TooMany, r.flow.error)
        assertEquals(30, r.flow.retryAfterSeconds)
        r.login = { _, _ -> throw IOException("down") }
        r.flow.submitPassword("a", "b")
        assertEquals(SignInError.Unreachable, r.flow.error)
        assertNull(r.flow.retryAfterSeconds)
        r.login = { _, _ -> throw ApiException(500) }
        r.flow.submitPassword("a", "b")
        assertEquals(SignInError.Generic, r.flow.error)
    }
}
