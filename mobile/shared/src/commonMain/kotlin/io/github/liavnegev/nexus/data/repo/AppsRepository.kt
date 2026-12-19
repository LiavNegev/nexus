package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Serializable
data class Localized(val he: String = "", val en: String = "") {
    fun pick(lang: String) = if (lang == "he") he.ifEmpty { en } else en.ifEmpty { he }
}

@Serializable
data class FieldOption(val value: String, val label: Localized = Localized())

/** One install-form field the catalog declares (string, password, enum or boolean). */
@Serializable
data class AppField(
    val key: String,
    val type: String,
    val label: Localized = Localized(),
    val default: JsonElement? = null,
    val minLength: Int? = null,
    val maxLength: Int? = null,
    val options: List<FieldOption> = emptyList(),
)

@Serializable
data class AppInstall(val appId: String = "", val status: String = "", val ports: Map<String, Int> = emptyMap())

@Serializable
data class AppJob(
    val id: String,
    val appId: String = "",
    val action: String = "",
    val status: String = "queued",
    val log: String = "",
    val error: String? = null,
    val requestedAt: String = "",
    val finishedAt: String? = null,
)

@Serializable
data class StoreApp(
    val id: String,
    val name: String,
    val tagline: Localized = Localized(),
    val description: Localized = Localized(),
    val notes: Localized? = null,
    val category: String = "tools",
    val icon: String = "",
    val homepage: String = "",
    val featured: Boolean = false,
    val memoryMb: Int = 0,
    val defaultWebPort: Int = 0,
    val webPortFixed: Boolean = false,
    val fields: List<AppField> = emptyList(),
    val state: String = "available",
    val suggestion: Localized? = null,
    val install: AppInstall? = null,
    val job: AppJob? = null,
    val updateAvailable: Boolean = false,
)

@Serializable
data class StoreOverview(val apps: List<StoreApp> = emptyList(), val dockerOk: Boolean = true)

@Serializable
data class JobStarted(val jobId: String)

/** App store (admin): GET /apps, install, uninstall, actions and job polling. */
class AppsRepository(private val repo: Repository) {
    private val raw = RawApi(repo)

    /** The base address now in use (it can change at runtime), for building an app's own address. */
    val serverBase: String get() = repo.base

    suspend fun overview(): Loaded<StoreOverview> =
        repo.cached("apps.overview", StoreOverview.serializer()) { raw.get("/apps") }

    suspend fun job(id: String): AppJob = repo.call { raw.get("/apps/jobs/$id") }

    /** Password re-entry is required by the server. [fields] are the typed answers. */
    suspend fun install(appId: String, password: String, fields: Map<String, JsonElement>, webPort: Int?): String =
        repo.call<JobStarted> {
            raw.post("/apps/${encodePath(appId)}/install", buildJsonObject {
                put("password", password)
                put("fields", JsonObject(fields))
                put("webPort", webPort?.let { JsonPrimitive(it) } ?: JsonNull)
            })
        }.jobId

    suspend fun uninstall(appId: String, password: String, deleteData: Boolean, confirmName: String?): String =
        repo.call<JobStarted> {
            raw.post("/apps/${encodePath(appId)}/uninstall", buildJsonObject {
                put("password", password)
                put("deleteData", deleteData)
                if (deleteData && confirmName != null) put("confirmName", confirmName)
            })
        }.jobId

    suspend fun action(appId: String, action: String): String =
        repo.call<JobStarted> { raw.post("/apps/${encodePath(appId)}/action", buildJsonObject { put("action", action) }) }.jobId
}
