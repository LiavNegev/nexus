package io.github.liavnegev.nexus.update

import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** The release the server offers (GET /api/v1/mobile/app). */
@Serializable
data class ReleaseInfo(
    val versionCode: Long,
    val versionName: String,
    val sha256: String,
    val size: Long,
    val publishedAt: String = "",
    val notes: String? = null,
)

sealed interface UpdateCheckResult {
    data class Available(val release: ReleaseInfo) : UpdateCheckResult
    data object UpToDate : UpdateCheckResult
    /** The server has no APK published (404). */
    data object NotPublished : UpdateCheckResult
    data class Error(val message: String) : UpdateCheckResult
}

/** Asks the Nexus server whether a newer app exists. No Android APIs; testable with Ktor's MockEngine. */
class UpdateChecker(private val client: HttpClient) {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    suspend fun check(origin: String, installedVersionCode: Long): UpdateCheckResult = try {
        val response = client.get(origin.trimEnd('/') + "/api/v1/mobile/app")
        when {
            response.status == HttpStatusCode.NotFound -> UpdateCheckResult.NotPublished
            response.status.value !in 200..299 -> UpdateCheckResult.Error("HTTP ${response.status.value}")
            else -> {
                val release = json.decodeFromString(ReleaseInfo.serializer(), response.bodyAsText())
                if (release.versionCode <= 0 || release.size <= 0 || release.sha256.length != 64) {
                    UpdateCheckResult.Error("invalid release")
                } else if (release.versionCode > installedVersionCode) UpdateCheckResult.Available(release)
                else UpdateCheckResult.UpToDate
            }
        }
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        UpdateCheckResult.Error(e.message ?: e::class.simpleName ?: "error")
    }
}
