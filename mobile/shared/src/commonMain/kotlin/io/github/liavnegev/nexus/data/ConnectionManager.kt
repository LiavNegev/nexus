package io.github.liavnegev.nexus.data

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.ktor.client.engine.HttpClientEngine
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Knows every saved address of the one Nexus server and which of them answers right now
 * (ADR-025 point 3). [activeOrigin] is Compose state; [Repository] reads it per request, so a
 * switch needs no restart and no new sign-in (the bearer token is the same on every address).
 */
class ConnectionManager(
    initialOrigins: List<String>,
    private val engine: HttpClientEngine? = null,
    private val probeTimeoutMs: Long = 2_500,
) {
    private val saved = mutableStateListOf<String>().apply { addAll(initialOrigins) }
    val origins: List<String> get() = saved

    /**
     * The address requests go to. Starts as the first saved one so the first request needs no
     * wait; [probe] corrects it. Kept (not cleared) when nothing answers, so offline requests
     * fail fast into the cache instead of hitting a null.
     */
    var activeOrigin: String? by mutableStateOf(initialOrigins.firstOrNull())
        private set

    /** Last probe result per origin: true answered, false did not, absent = never probed. */
    val reachable = mutableStateMapOf<String, Boolean>()

    var probing: Boolean by mutableStateOf(false)
        private set

    private val lock = Mutex()
    private var generation = 0

    fun setOrigins(list: List<String>) {
        saved.clear(); saved.addAll(list)
        reachable.keys.retainAll(list.toSet())
        if (activeOrigin !in list) activeOrigin = list.firstOrNull()
    }

    /**
     * Asks `/api/v1/health` of every allowed saved origin at once (each limited to the probe
     * timeout) and makes the fastest Nexus answer active. Returns it, or null when none answered.
     * Calls that arrive while a probe is running share its result instead of starting another.
     */
    suspend fun probe(): String? {
        val seen = generation
        lock.withLock {
            if (generation != seen) return activeOrigin.takeIf { reachable[it] == true }
            probing = true
            try {
                val targets = saved.toList().filter { ServerUrl.isAllowedOrigin(it) }
                var winner: String? = null
                coroutineScope {
                    targets.map { origin ->
                        async {
                            val ok = withTimeoutOrNull(probeTimeoutMs) { Repository.checkHealth(origin, engine) } == HealthCheck.Ok
                            reachable[origin] = ok
                            // First to answer wins; later answers only update their LED.
                            if (ok && winner == null) { winner = origin; activeOrigin = origin }
                        }
                    }.awaitAll()
                }
                return winner
            } catch (e: CancellationException) {
                throw e
            } finally {
                probing = false
                generation++
            }
        }
    }

    /**
     * Called when a request failed with a network error. Returns the origin to retry on, or null
     * when the current one is still the best (nothing else answers).
     */
    internal suspend fun reprobeAfterFailure(failedOrigin: String): String? {
        val now = activeOrigin
        // Another request already moved us: just follow it.
        if (now != null && now != failedOrigin && reachable[now] == true) return now
        reachable[failedOrigin] = false
        val next = probe()
        return next?.takeIf { it != failedOrigin }
    }
}
