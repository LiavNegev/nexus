package io.github.liavnegev.nexus.update

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.platform.KeyValueStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

enum class UpdateError { Network, NotPublished, Server, Download, Verify, Permission, Install }

/** Progress of a download. [total] is the size announced by the server (0 when unknown). */
sealed interface DownloadEvent {
    data class Progress(val bytes: Long, val total: Long) : DownloadEvent
    /** [handle] is an opaque reference (Android: file path) to hand to [UpdatePlatform.install]. */
    data class Done(val handle: String) : DownloadEvent
    data class Failed(val error: UpdateError) : DownloadEvent
}

/** What the platform (Android) provides to the controller. */
interface UpdatePlatform {
    val installedVersionCode: Long
    val installedVersionName: String
    /** Downloads and verifies the APK of [release] from [origin]. Emits progress, ends with Done or Failed. */
    fun download(origin: String, release: ReleaseInfo): kotlinx.coroutines.flow.Flow<DownloadEvent>
    /** Hands the verified file to the system installer. Null on success, otherwise the reason. */
    suspend fun install(handle: String): UpdateError?
    /** Turns the periodic background check on or off. */
    fun setBackgroundChecks(enabled: Boolean)
}

data class UpdateUiState(
    val installedVersion: String = "",
    val latest: ReleaseInfo? = null,
    val checking: Boolean = false,
    /** 0f..1f while downloading; null otherwise. Negative = size unknown. */
    val downloadProgress: Float? = null,
    val installing: Boolean = false,
    val upToDate: Boolean = false,
    val error: UpdateError? = null,
    val autoCheck: Boolean = true,
)

/**
 * Plain state holder for the Settings "Updates" block. Hosted by the app (not by a screen) so a running
 * download survives navigation.
 */
class UpdateController(
    private val scope: CoroutineScope,
    private val env: UpdateEnvironment,
    private val checker: UpdateChecker,
    private val platform: UpdatePlatform,
    private val store: KeyValueStore,
) {
    var state by mutableStateOf(
        UpdateUiState(
            installedVersion = platform.installedVersionName,
            autoCheck = store.get(AUTO_KEY) != "false",
        ),
    )
        private set

    private var job: Job? = null

    init { platform.setBackgroundChecks(state.autoCheck) }

    fun check() {
        if (job?.isActive == true) return
        job = scope.launch {
            state = state.copy(checking = true, error = null, upToDate = false)
            val origin = env.currentOrigin()
            if (origin == null) { state = state.copy(checking = false, error = UpdateError.Network); return@launch }
            state = when (val r = checker.check(origin, platform.installedVersionCode)) {
                is UpdateCheckResult.Available -> state.copy(checking = false, latest = r.release)
                UpdateCheckResult.UpToDate -> state.copy(checking = false, latest = null, upToDate = true)
                UpdateCheckResult.NotPublished -> state.copy(checking = false, latest = null, error = UpdateError.NotPublished)
                is UpdateCheckResult.Error -> state.copy(checking = false, error = UpdateError.Network)
            }
        }
    }

    fun install() {
        val release = state.latest ?: return
        if (job?.isActive == true) return
        job = scope.launch {
            val origin = env.currentOrigin() ?: run { state = state.copy(error = UpdateError.Network); return@launch }
            state = state.copy(error = null, downloadProgress = 0f)
            try {
                platform.download(origin, release).collect { ev ->
                    when (ev) {
                        is DownloadEvent.Progress ->
                            state = state.copy(downloadProgress = if (ev.total > 0) (ev.bytes.toFloat() / ev.total).coerceIn(0f, 1f) else -1f)
                        is DownloadEvent.Failed -> state = state.copy(downloadProgress = null, error = ev.error)
                        is DownloadEvent.Done -> {
                            state = state.copy(downloadProgress = null, installing = true)
                            val err = platform.install(ev.handle)
                            state = state.copy(installing = false, error = err)
                        }
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                state = state.copy(downloadProgress = null, installing = false, error = UpdateError.Download)
            }
        }
    }

    fun setAutoCheck(on: Boolean) {
        store.put(AUTO_KEY, on.toString())
        state = state.copy(autoCheck = on)
        platform.setBackgroundChecks(on)
    }

    private companion object { const val AUTO_KEY = "update_auto_check" }
}
