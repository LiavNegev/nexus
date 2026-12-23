package io.github.liavnegev.nexus.ui.modules.finance

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.TextStyle
import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.FinanceRepository
import io.github.liavnegev.nexus.data.repo.FinanceState
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

enum class RequestError { Network, Failed }

/** The finance state on screen: loaded, refreshed on a timer, replaced by every write's answer (as the web's useFinance). */
class FinanceModel(val repo: FinanceRepository, private val scope: CoroutineScope) {
    var state: FinanceState? by mutableStateOf(null)
        private set
    var offlineSinceMs: Long? by mutableStateOf(null)
        private set
    var failed by mutableStateOf(false)
        private set
    var loading by mutableStateOf(false)
        private set

    val active get() = state?.connections?.any { it.working } == true

    fun refresh() {
        if (loading) return
        scope.launch { load() }
    }

    suspend fun load() {
        loading = true
        try {
            val l = repo.state()
            state = l.value
            offlineSinceMs = l.offlineSinceMs
            failed = false
        } catch (e: CancellationException) {
            throw e
        } catch (_: UnauthorizedException) {
        } catch (_: Exception) {
            failed = state == null
        } finally {
            loading = false
        }
    }

    /** Runs a write; its answer is the fresh state. Null on success, else what went wrong. */
    suspend fun mutate(block: suspend () -> FinanceState): RequestError? = try {
        state = block()
        offlineSinceMs = null
        null
    } catch (e: CancellationException) {
        throw e
    } catch (_: UnauthorizedException) {
        RequestError.Failed
    } catch (_: ApiException) {
        RequestError.Failed
    } catch (_: Exception) {
        RequestError.Network
    }
}

/** Money text in the web's format, wrapped so it stays one left-to-right run in Hebrew. */
class MoneyFormat(private val language: String) {
    fun exact(amount: Double, currency: String = "ILS") = isolateLtr(formatMoney(language, amount, currency))
    fun whole(amount: Double, currency: String = "ILS") = isolateLtr(formatMoney(language, amount, currency, whole = true))
    fun signedExact(amount: Double, currency: String = "ILS") = isolateLtr(formatMoney(language, amount, currency, signed = true))
    fun signedWhole(amount: Double, currency: String = "ILS") = isolateLtr(formatMoney(language, amount, currency, whole = true, signed = true))
}

@Composable
fun rememberMoney(): MoneyFormat = MoneyFormat(LocalUiLanguage.current)

val MoneyStyle: TextStyle @androidx.compose.runtime.Composable get() = NexusNumbers
