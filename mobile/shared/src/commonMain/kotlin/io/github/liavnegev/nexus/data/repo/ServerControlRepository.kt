package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.apis.ServerApi
import io.github.liavnegev.nexus.api.infrastructure.HttpResponse
import io.github.liavnegev.nexus.api.models.ContainerUpdate
import io.github.liavnegev.nexus.api.models.ContainerUpdatePlan
import io.github.liavnegev.nexus.api.models.ContainerUpdateRequest
import io.github.liavnegev.nexus.api.models.FreshAuth
import io.github.liavnegev.nexus.api.models.ServerComponentId
import io.github.liavnegev.nexus.api.models.ServerConflictError
import io.github.liavnegev.nexus.api.models.ServerJobDetail
import io.github.liavnegev.nexus.api.models.ServerJobStarted
import io.github.liavnegev.nexus.api.models.ServerUpdates
import io.github.liavnegev.nexus.api.models.UpdateStatus
import io.github.liavnegev.nexus.api.models.UpdateWarning
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.NexusJson
import io.github.liavnegev.nexus.data.Repository
import io.ktor.client.statement.bodyAsText

/** The answer to "start this job". Other failures (403, 429, 503, no network) are exceptions. */
sealed interface JobStart {
    data class Started(val jobId: String) : JobStart
    /** Another job is running: the page shows that one. */
    data class Busy(val jobId: String?) : JobStart
    data class Blocked(val reason: String?) : JobStart
    data class NeedsAcceptance(val warnings: List<UpdateWarning>) : JobStart
    data object UpToDate : JobStart
}

enum class PowerAction(internal val api: ServerApi.ActionRunServerPower) {
    Reboot(ServerApi.ActionRunServerPower.REBOOT),
    Shutdown(ServerApi.ActionRunServerPower.SHUTDOWN),
}

/** Updates, power and their jobs (admin, ADR-028). Everything runs in the host service; this only asks. */
class ServerControlRepository(private val repo: Repository) {
    private val api get() = repo.api(::ServerApi)

    suspend fun updates(): Loaded<ServerUpdates> =
        repo.cached("server.updates", ServerUpdates.serializer()) { api.getServerUpdates() }

    suspend fun plan(name: String): ContainerUpdatePlan = repo.call { api.getContainerUpdatePlan(name) }

    suspend fun check(): JobStart = start { api.checkServerUpdates() }
    suspend fun updateAll(): JobStart = start { api.updateAllContainers() }
    suspend fun updateContainer(name: String, accepted: List<UpdateWarning>): JobStart =
        start { api.updateContainer(name, ContainerUpdateRequest(acceptWarnings = accepted)) }
    suspend fun updateComponent(id: ServerComponentId): JobStart = start { api.updateServerComponent(id) }
    suspend fun installDebian(): JobStart = start { api.installDebianUpdates() }
    suspend fun power(action: PowerAction, password: String): JobStart = start { api.runServerPower(action.api, FreshAuth(password)) }

    /** Not through the cache: during an update "no answer" is expected and must not mark the app offline. */
    suspend fun job(id: String, after: Long): ServerJobDetail = repo.call { api.getServerJob(id, after.toInt()) }

    private suspend fun start(send: suspend () -> HttpResponse<ServerJobStarted>): JobStart {
        val r = send()
        if (r.status == 409) parseConflict(r.response.bodyAsText())?.let { return it }
        return JobStart.Started(repo.checked(r).body().jobId)
    }
}

/** The body of a 409; null when it is not one this app knows. */
fun parseConflict(body: String): JobStart? {
    val e = try { NexusJson.decodeFromString(ServerConflictError.serializer(), body) } catch (_: Exception) { return null }
    return when (e.error) {
        ServerConflictError.Error.BUSY -> JobStart.Busy(e.jobId)
        ServerConflictError.Error.BLOCKED -> JobStart.Blocked(e.reason)
        ServerConflictError.Error.WARNINGS_NOT_ACCEPTED -> JobStart.NeedsAcceptance(e.warnings.orEmpty())
        ServerConflictError.Error.UP_TO_DATE -> JobStart.UpToDate
    }
}

/** What "Update all" takes: the server applies the same rule (contract, /server/updates/all). */
fun updatableAtOnce(containers: List<ContainerUpdate>): List<ContainerUpdate> =
    containers.filter { it.status == UpdateStatus.AVAILABLE && it.blocked == null && it.warnings.isEmpty() }

/** "1.2 → 1.3"; null when the versions say nothing (the same label on a newer image, or no label). */
fun versionChange(current: String?, new: String?): String? =
    if (new == null || new == current) null else "${current ?: "–"} → $new"
