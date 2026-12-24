package io.github.liavnegev.nexus.ui.modules.server

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.github.liavnegev.nexus.api.models.ServerJob
import io.github.liavnegev.nexus.api.models.ServerUpdates
import io.github.liavnegev.nexus.api.models.UpdateWarning
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.JobStart
import io.github.liavnegev.nexus.data.repo.ServerControlRepository
import io.github.liavnegev.nexus.data.repo.ServerJobTracker
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.ui.LocalViewState
import io.github.liavnegev.nexus.ui.RemoteState
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.StringResource
import kotlin.time.Clock

/** The id of the job this phone follows, kept over a restart of the app. */
private const val JOB_KEY = "server.job"

/** The updates answer, the running job and starting a new one; one per Server page. */
@Stable
class ServerControl internal constructor(
    val api: ServerControlRepository,
    private val scope: CoroutineScope,
    val tracker: ServerJobTracker,
    internal val updates: RemoteState<ServerUpdates>,
) {
    /** A request that starts a job is on its way. */
    var sending by mutableStateOf(false)
        private set
    var error: StringResource? by mutableStateOf(null)
        private set
    /** Grows when a job was started here: the page then scrolls up to it. */
    var started by mutableIntStateOf(0)
        private set

    val data: ServerUpdates? get() = updates.data
    /** Updates and power need the host service, and one job runs at a time. */
    val canStart: Boolean get() = data?.host?.available == true && !tracker.active && !sending

    /** While the server is expected to be away, asking for more data would only mark the app offline. */
    val serverAway: Boolean get() = tracker.reconnecting

    fun refresh() { if (!serverAway) updates.refresh() }
    fun clearError() { error = null }

    /**
     * Starts a job. [onStarted] closes the dialog; a wrong password or a refusal keeps it open with
     * [error] shown. [onWarnings] gets the warnings the server wants accepted first.
     */
    fun start(onStarted: () -> Unit = {}, onWarnings: (List<UpdateWarning>) -> Unit = {}, send: suspend ServerControlRepository.() -> JobStart) {
        if (sending) return
        scope.launch {
            sending = true; error = null
            try {
                when (val r = api.send()) {
                    is JobStart.Started -> { tracker.attach(r.jobId); onStarted(); started++ }
                    // Someone else's job (or our own request, sent twice over a bad connection): show it.
                    is JobStart.Busy -> { r.jobId?.let(tracker::attach); onStarted(); error = Res.string.server_err_busy; started++ }
                    is JobStart.Blocked -> error = blockText(r.reason)
                    is JobStart.NeedsAcceptance -> { error = Res.string.server_err_warnings; onWarnings(r.warnings) }
                    JobStart.UpToDate -> { error = Res.string.server_err_up_to_date; refresh() }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
                // signed out by the controller
            } catch (e: Exception) {
                error = startErrorText(e)
                // The answer may have been lost on the way back while the job did start.
                if (error == Res.string.server_err_offline) refresh()
            } finally {
                sending = false
            }
        }
    }
}

/** [onServerBack] reloads the rest of the page after an outage or a finished job. */
@Composable
internal fun rememberServerControl(repo: Repository, onServerBack: () -> Unit): ServerControl {
    val scope = rememberCoroutineScope()
    val views = LocalViewState.current
    val control = remember(repo, views) {
        val api = ServerControlRepository(repo)
        val updates = RemoteState(scope) { api.updates() }
        lateinit var tracker: ServerJobTracker
        tracker = ServerJobTracker(
            fetch = api::job,
            remembered = views?.get(JOB_KEY),
            save = { views?.put(JOB_KEY, it.orEmpty()) },
            nowMs = { Clock.System.now().toEpochMilliseconds() },
            onBack = { repo.tryOnline(); onServerBack() },
            onFinished = { job ->
                // "Check now" has no result of its own: the list below is the result.
                if (job.kind == ServerJob.Kind.CHECK && job.status == ServerJob.Status.SUCCEEDED) tracker.dismiss()
                updates.refresh(); onServerBack()
            },
        )
        ServerControl(api, scope, tracker, updates)
    }
    val tracker = control.tracker
    val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateFlow.collectAsState()
    val inFront = lifecycle.isAtLeast(Lifecycle.State.STARTED)
    // Back in front: asks again at once, with the full time for reconnecting.
    LaunchedEffect(tracker, tracker.jobId, tracker.round, inFront) { if (inFront) tracker.follow() }
    // "Another action is running" and the like end with that action.
    LaunchedEffect(tracker.active) { if (!tracker.active) control.clearError() }
    LaunchedEffect(control) { while (true) { control.refresh(); delay(60_000) } }
    // Only a fresh answer: one from the phone's cache may name a job that ended long ago.
    val data = control.updates.data
    LaunchedEffect(data) { if (control.updates.offlineSinceMs == null) tracker.seen(data?.activeJob) }
    return control
}
