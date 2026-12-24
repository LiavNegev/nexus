package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import io.ktor.http.encodeURLParameter
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class HostDisk(val label: String, val total: Double = 0.0, val used: Double = 0.0, val notMounted: Boolean = false)

@Serializable
data class HostState(
    val sampledAt: String,
    val cpuPct: Double? = null,
    val cpuCount: Int = 1,
    val memUsed: Double? = null,
    val memTotal: Double? = null,
    val load1: Double? = null,
    val tempC: Double? = null,
    val uptimeS: Double? = null,
    val disks: List<HostDisk> = emptyList(),
)

/** The server's logo choice: an app logo ([slug]) or an emoji ([value]). */
@Serializable
data class AppIcon(val kind: String = "", val slug: String? = null, val value: String? = null)

@Serializable
data class ContainerView(
    val id: String,
    val name: String,
    val image: String = "",
    val project: String? = null,
    val state: String = "",
    val health: String? = null,
    val startedAt: String? = null,
    val finishedAt: String? = null,
    val exitCode: Int = 0,
    val oomKilled: Boolean = false,
    val restartCount: Int = 0,
    val restartPolicy: String = "no",
    val ports: List<String> = emptyList(),
    @SerialName("protected") val isProtected: Boolean = false,
    val icon: AppIcon? = null,
    val storeApp: String? = null,
    val cpuPct: Double? = null,
    val memUsed: Double? = null,
    val updateAvailable: Boolean = false,
)

@Serializable
data class ServerOverview(
    val host: HostState? = null,
    val containers: List<ContainerView> = emptyList(),
    val stackIcons: Map<String, AppIcon> = emptyMap(),
    val dockerOk: Boolean = true,
    val generatedAt: String = "",
)

@Serializable
data class HistoryPoint(val t: Long, val cpu: Double? = null, val mem: Double? = null, val temp: Double? = null)

@Serializable
data class HistoryAnswer(val points: List<HistoryPoint> = emptyList())

@Serializable
data class UsageTotals(val cpuPct: Double? = null, val memUsed: Double? = null)

@Serializable
data class BreakdownItem(val name: String, val cpuPct: Double? = null, val memUsed: Double? = null)

@Serializable
data class Breakdown(
    val from: Long,
    val to: Long,
    val host: UsageTotals = UsageTotals(),
    val containers: List<BreakdownItem> = emptyList(),
    val outside: UsageTotals = UsageTotals(),
)

enum class ContainerAction(val path: String) { Start("start"), Stop("stop"), Restart("restart") }

/** Server page data (admin): GET /server, /server/history, /server/breakdown, container actions and logs. */
class ServerRepository(private val repo: Repository) {
    private val raw = RawApi(repo)

    suspend fun overview(): Loaded<ServerOverview> =
        repo.cached("server.overview", ServerOverview.serializer()) { raw.get("/server") }

    suspend fun history(range: String, container: String? = null): Loaded<HistoryAnswer> =
        repo.cached("server.history.$range.${container ?: "host"}", HistoryAnswer.serializer()) {
            raw.get("/server/history", buildMap { put("range", range); container?.let { put("container", it) } })
        }

    /** Live CPU and memory, see [streamServerLive]. */
    suspend fun live(container: String?, onStatus: (LiveStatus) -> Unit, onPoints: (List<HistoryPoint>) -> Unit) =
        repo.streamServerLive(container, onStatus, onPoints)

    suspend fun breakdown(range: String, from: Long): Breakdown =
        repo.call { raw.get("/server/breakdown", mapOf("range" to range, "from" to from.toString())) }

    suspend fun act(name: String, action: ContainerAction) {
        repo.call<kotlinx.serialization.json.JsonObject> { raw.post("/server/containers/${encodePath(name)}/${action.path}") }
    }

    /**
     * The last [tail] lines. The web page streams them with `follow`; the app asks again every few
     * seconds instead (a held-open stream does not survive the phone sleeping), same lines.
     */
    suspend fun logs(name: String, tail: Int = 300): String =
        repo.tracked { raw.text("/server/containers/${encodePath(name)}/logs", mapOf("tail" to tail.toString(), "follow" to "false")) }
}

internal fun encodePath(s: String): String = s.encodeURLParameter()
