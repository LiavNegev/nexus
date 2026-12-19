package io.github.liavnegev.nexus.auth

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.LoginOutcome
import io.github.liavnegev.nexus.data.isNetworkError
import kotlinx.coroutines.CancellationException

enum class SignInStep { Password, Code }

enum class SignInError { WrongCredentials, WrongCode, Expired, TooMany, Unreachable, ServerTooOld, Generic }

/**
 * The in-app sign-in (ADR-025 point 2) as a small state machine, kept out of the composables so
 * it can be tested: password -> (token | challenge -> code or backup code -> token).
 * [onSignedIn] stores the token; this class never keeps it.
 */
class SignInFlow(
    private val login: suspend (email: String, password: String) -> LoginOutcome,
    private val twoFactor: suspend (challenge: String, code: String?, backupCode: String?) -> LoginOutcome.Token,
    private val onSignedIn: (LoginOutcome.Token) -> Unit,
) {
    var step by mutableStateOf(SignInStep.Password)
        private set
    var busy by mutableStateOf(false)
        private set
    var error: SignInError? by mutableStateOf(null)
        private set
    /** Seconds the server asked us to wait after a 429, when it said. */
    var retryAfterSeconds: Int? by mutableStateOf(null)
        private set

    private var challenge: String? = null

    fun reset() { step = SignInStep.Password; busy = false; error = null; retryAfterSeconds = null; challenge = null }

    /** Back from the code step (the challenge is dropped; the user types the password again). */
    fun backToPassword() = reset()

    suspend fun submitPassword(email: String, password: String) {
        if (busy) return
        begin()
        try {
            when (val r = login(email.trim(), password)) {
                is LoginOutcome.Token -> finish(r)
                is LoginOutcome.TwoFactor -> { challenge = r.challenge; step = SignInStep.Code }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            fail(e)
        } finally {
            busy = false
        }
    }

    /** Exactly one of [code] (6 digits) and [backupCode] is used, by which one is non-null. */
    suspend fun submitCode(code: String?, backupCode: String?) {
        val c = challenge ?: run { step = SignInStep.Password; error = SignInError.Expired; return }
        if (busy) return
        begin()
        try {
            finish(twoFactor(c, code?.trim(), backupCode?.trim()))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            fail(e)
        } finally {
            busy = false
        }
    }

    private fun begin() { busy = true; error = null; retryAfterSeconds = null }

    private fun finish(t: LoginOutcome.Token) {
        reset()
        onSignedIn(t)
    }

    private fun fail(e: Exception) {
        retryAfterSeconds = null
        if (e is ApiException) {
            when {
                e.code == "invalid_challenge" || (e.status == 400 && step == SignInStep.Code) -> {
                    // The 5-minute challenge ran out or was used up: start again from the password.
                    challenge = null; step = SignInStep.Password; error = SignInError.Expired
                }
                e.status == 429 -> { error = SignInError.TooMany; retryAfterSeconds = e.retryAfterSeconds }
                e.status == 401 -> error = if (step == SignInStep.Code) SignInError.WrongCode else SignInError.WrongCredentials
                // 404/405 on the password step: the server predates in-app sign-in (ADR-025) and must be
                // updated. Saying "wrong password" or "try again" here sent the owner chasing his password.
                (e.status == 404 || e.status == 405) && step == SignInStep.Password -> error = SignInError.ServerTooOld
                else -> error = SignInError.Generic
            }
        } else {
            error = if (isNetworkError(e)) SignInError.Unreachable else SignInError.Generic
        }
    }
}
