@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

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
                // Saved order is the preference (e.g. home network before Tailscale). Probe all at
                // once; after the first answer, give better-ranked addresses a short grace period,
                // then take the best-ranked one that answered. Unranked "fastest wins" flipped at random.
                val firstOk = kotlinx.coroutines.CompletableDeferred<Unit>()
                val winner = coroutineScope {
                    val checks = targets.map { origin ->
                        async {
                            val ok = withTimeoutOrNull(probeTimeoutMs) { Repository.checkHealth(origin, engine) } == HealthCheck.Ok
                            reachable[origin] = ok
                            if (ok) firstOk.complete(Unit)
                            ok
                        }
                    }
                    val all = async { checks.awaitAll() }
                    // Wait for everything, or for the first answer plus the grace period.
                    kotlinx.coroutines.selects.select<Unit> {
                        all.onAwait { }
                        firstOk.onAwait { }
                    }
                    if (!all.isCompleted) withTimeoutOrNull(GRACE_MS) { all.await() }
                    val best = targets.indices.firstOrNull { i -> checks[i].isCompleted && !checks[i].isCancelled && checks[i].getCompleted() }
                    // Stragglers are slower than the winner by more than the grace period: stop them
                    // so the app is not held up; their LED keeps its last known value.
                    all.cancel(); checks.forEach { if (!it.isCompleted) it.cancel() }
                    best?.let { targets[it] }
                }
                if (winner != null) activeOrigin = winner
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

    private companion object {
        /** How long a better-ranked address may lag behind the first answer and still win. */
        const val GRACE_MS = 300L
    }
}
