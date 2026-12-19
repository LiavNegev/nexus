package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.apis.NotificationsApi
import io.github.liavnegev.nexus.api.models.ListNotifications200Response
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** Notifications of the signed-in user: list, mark one read, mark all read. */
class NotificationsRepository(private val repo: Repository) {
    private val api get() = repo.api(::NotificationsApi)
    private val raw = RawApi(repo)

    suspend fun list(): Loaded<ListNotifications200Response> =
        repo.cached("notifications", ListNotifications200Response.serializer()) { api.listNotifications() }

    suspend fun markRead(id: String) { repo.call<JsonObject> { raw.post("/notifications/${encodePath(id)}/read") } }

    suspend fun markAllRead() { repo.call<JsonObject> { raw.post("/notifications/read-all") } }
}

/** A notification param as text ("name", "code", counts arrive as numbers or strings). */
fun paramText(params: Map<String, JsonElement>, key: String): String =
    (params[key] as? JsonPrimitive)?.contentOrNull.orEmpty()

fun paramCount(params: Map<String, JsonElement>, key: String = "count"): Int =
    (params[key] as? JsonPrimitive)?.contentOrNull?.toDoubleOrNull()?.toInt() ?: 0

/** How long ago something happened, in the coarse units the web's relative time uses. */
data class Ago(val unit: Unit, val amount: Int) {
    enum class Unit { Now, Minute, Hour, Day, Date }
}

fun agoOf(nowMs: Long, thenMs: Long): Ago {
    val s = (nowMs - thenMs) / 1000
    return when {
        s < 60 -> Ago(Ago.Unit.Now, 0)
        s < 3600 -> Ago(Ago.Unit.Minute, (s / 60).toInt())
        s < 86_400 -> Ago(Ago.Unit.Hour, (s / 3600).toInt())
        s < 7 * 86_400L -> Ago(Ago.Unit.Day, (s / 86_400).toInt())
        else -> Ago(Ago.Unit.Date, 0)
    }
}
