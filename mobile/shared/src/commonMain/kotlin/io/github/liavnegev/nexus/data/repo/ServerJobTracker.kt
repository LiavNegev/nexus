package io.github.liavnegev.nexus.data.repo

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.api.models.ServerJob
import io.github.liavnegev.nexus.api.models.ServerJobDetail
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.UnauthorizedException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

fun ServerJob.isFinished(): Boolean = status != ServerJob.Status.QUEUED && status != ServerJob.Status.RUNNING

/**
 * Follows one host job (an update, a reboot) to its end. The job may restart Nexus, Docker or the
 * whole server, so "no answer" is part of the plan: it keeps asking for [GIVE_UP_MS] and says
 * [reconnecting] meanwhile. The job's id is kept on the phone ([save]), so leaving the page or
 * restarting the app comes back to the same job and its result.
 */
class ServerJobTracker(
    private val fetch: suspend (id: String, after: Long) -> ServerJobDetail,
    remembered: String?,
    private val save: (String?) -> Unit,
    private val nowMs: () -> Long,
    /** The server answered again after an outage. */
    private val onBack: () -> Unit = {},
    private val onFinished: (ServerJob) -> Unit = {},
) {
    var jobId: String? by mutableStateOf(remembered?.takeIf { it.isNotEmpty() })
        private set
    var job: ServerJob? by mutableStateOf(null)
        private set
    var log: String by mutableStateOf("")
        private set
    var reconnecting by mutableStateOf(false)
        private set
    /** The server did not come back in time; [retry] asks again. */
    var gaveUp by mutableStateOf(false)
        private set
    /** Changes when [follow] should run again. */
    var round by mutableIntStateOf(0)
        private set
    private var offset = 0L
    private var dismissed: String? = null

    /** A job is running as far as the phone knows: nothing else can start now. */
    val active: Boolean get() = jobId != null && !gaveUp && job?.isFinished() != true

    fun attach(id: String) {
        if (id == jobId) return
        clearState()
        jobId = id
        save(id)
    }

    /** The updates answer names a running job (started on the web, or by another admin). */
    fun seen(running: ServerJob?) {
        if (running != null && !active && running.id != dismissed) attach(running.id)
    }

    fun dismiss() {
        dismissed = jobId
        clearState()
        jobId = null
        save(null)
    }

    fun retry() { gaveUp = false; round++ }

    private fun clearState() { job = null; log = ""; offset = 0; reconnecting = false; gaveUp = false }

    /** Polls until the job ends, the time for reconnecting runs out, or the caller cancels. */
    suspend fun follow() {
        val id = jobId ?: return
        if (job?.isFinished() == true || gaveUp) return
        var silentSince: Long? = null
        var backoff = FIRST_BACKOFF_MS
        while (id == jobId) {
            try {
                val d = fetch(id, offset)
                if (id != jobId) return
                if (reconnecting) { reconnecting = false; onBack() }
                silentSince = null; backoff = FIRST_BACKOFF_MS
                val more = d.logOffset > offset && d.log.isNotEmpty()
                offset = d.logOffset
                if (d.log.isNotEmpty()) log = (log + d.log).takeLast(LOG_KEEP)
                // A finished job may still have log to read: one answer holds at most 64 KiB.
                if (d.job.isFinished() && !more) { job = d.job; onFinished(d.job); return }
                if (!d.job.isFinished()) { job = d.job; delay(POLL_MS) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
                return // the controller already moved to sign-in
            } catch (e: Exception) {
                // 404: the server no longer knows the job. 403: not an admin any more.
                if (e is ApiException && (e.status == 404 || e.status == 403)) { if (id == jobId) dismiss(); return }
                if (id != jobId) return
                val now = nowMs()
                val since = silentSince ?: now.also { silentSince = it }
                reconnecting = true
                if (now - since >= GIVE_UP_MS) { reconnecting = false; gaveUp = true; return }
                delay(backoff)
                backoff = (backoff * 2).coerceAtMost(MAX_BACKOFF_MS)
            }
        }
    }

    companion object {
        const val POLL_MS = 1_500L
        const val FIRST_BACKOFF_MS = 1_000L
        const val MAX_BACKOFF_MS = 10_000L
        /** The contract asks for at least 10 minutes; a slow machine with a disk check needs longer. */
        const val GIVE_UP_MS = 20 * 60_000L
        const val LOG_KEEP = 60_000
    }
}
