package io.github.liavnegev.nexus.notify

import io.github.liavnegev.nexus.data.NexusJson
import io.github.liavnegev.nexus.update.UpdateEnvironment
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.Serializable

sealed interface NoticeAnswer {
    data class Ok(val list: List<ServerNotice>, val upcoming: Upcoming) : NoticeAnswer
    /** The session ended, or the server has no such settings (an older version): show nothing. */
    data object Nothing : NoticeAnswer
    data object Unreachable : NoticeAnswer
}

/**
 * Asks the server from the background. Not through Repository, whose memory belongs to the
 * screens; the address and the token come from the same place as for the update check.
 */
class NoticeClient(private val client: HttpClient, private val env: UpdateEnvironment) {
    @Serializable private data class ListAnswer(val notifications: List<ServerNotice> = emptyList())
    private class Status(val code: Int) : Exception("HTTP $code")

    suspend fun fetch(): NoticeAnswer {
        val bearer = env.token() ?: return NoticeAnswer.Nothing
        val origin = env.currentOrigin() ?: return NoticeAnswer.Unreachable
        return try {
            coroutineScope {
                val list = async { get(origin, "/notifications", bearer) }
                val upcoming = async { get(origin, "/notifications/upcoming", bearer) }
                NoticeAnswer.Ok(
                    NexusJson.decodeFromString(ListAnswer.serializer(), list.await()).notifications,
                    NexusJson.decodeFromString(Upcoming.serializer(), upcoming.await()),
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Status) {
            if (e.code == 401 || e.code == 404) NoticeAnswer.Nothing else NoticeAnswer.Unreachable
        } catch (_: Exception) {
            NoticeAnswer.Unreachable
        }
    }

    private suspend fun get(origin: String, path: String, bearer: String): String {
        val r = client.get(origin.trimEnd('/') + "/api/v1" + path) { header(HttpHeaders.Authorization, "Bearer $bearer") }
        val body = r.bodyAsText()
        if (r.status.value !in 200..299) throw Status(r.status.value)
        return body
    }
}
