package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.apis.SharingApi
import io.github.liavnegev.nexus.api.apis.SmartHomeApi
import io.github.liavnegev.nexus.api.models.Entity
import io.github.liavnegev.nexus.api.models.EntityAction
import io.github.liavnegev.nexus.api.models.HaConnection
import io.github.liavnegev.nexus.api.models.HaConnectionInput
import io.github.liavnegev.nexus.api.models.Instance
import io.github.liavnegev.nexus.api.models.InstanceModule
import io.github.liavnegev.nexus.api.models.ListRooms200Response
import io.github.liavnegev.nexus.api.models.Room
import io.github.liavnegev.nexus.api.models.UpdateRoomRequest
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.NexusJson
import io.github.liavnegev.nexus.data.Repository
import io.ktor.client.plugins.HttpTimeoutConfig
import io.ktor.client.plugins.timeout
import io.ktor.client.request.accept
import io.ktor.client.request.parameter
import io.ktor.client.request.prepareGet
import io.ktor.client.statement.bodyAsChannel
import io.ktor.http.ContentType
import io.ktor.utils.io.readUTF8Line
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.serialization.json.JsonPrimitive

/** What the signed-in user may do on the smart home being shown (`owner` for their own). */
enum class HomeAccess { Owner, Edit, View }

data class HomeAccessInfo(val access: HomeAccess, val sharedBy: String?)

/** Wraps the generated smart-home API for one instance (`null` = the user's own). */
class SmartHomeRepository(private val repo: Repository, private val instance: String?) {
    private val api get() = repo.api(::SmartHomeApi)
    private fun key(part: String) = "smarthome.$part.${instance ?: "own"}"

    suspend fun connection(): Loaded<HaConnection> =
        repo.cached(key("connection"), HaConnection.serializer()) { api.getHomeAssistantConnection(instance) }

    suspend fun rooms(): Loaded<List<Room>> {
        val l = repo.cached(key("rooms"), ListRooms200Response.serializer()) { api.listRooms(instance) }
        return Loaded(l.value.rooms, l.offlineSinceMs)
    }

    /** Owner only. Throws ApiException(code = invalid_url | ha_unreachable | ha_unauthorized ...). */
    suspend fun saveConnection(url: String, token: String): HaConnection =
        repo.call { api.saveHomeAssistantConnection(HaConnectionInput(url = url, token = token)) }

    suspend fun disconnect() {
        repo.checked(api.deleteHomeAssistantConnection())
    }

    suspend fun updateRoom(roomId: String, patch: UpdateRoomRequest): Room =
        repo.call { api.updateRoom(roomId, patch, instance) }

    suspend fun runAction(entityId: String, action: EntityAction.Action, value: Double? = null): Entity =
        repo.call { api.runEntityAction(entityId, EntityAction(action, value?.let { JsonPrimitive(it) }), instance) }

    suspend fun runAction(entityId: String, action: EntityAction.Action, value: String): Entity =
        repo.call { api.runEntityAction(entityId, EntityAction(action, JsonPrimitive(value)), instance) }

    /** Owner for the user's own instance; otherwise the permission and owner name of the shared one. */
    suspend fun access(): HomeAccessInfo {
        if (instance == null) return HomeAccessInfo(HomeAccess.Owner, null)
        val list = repo.cached("instances", io.github.liavnegev.nexus.api.models.ListInstances200Response.serializer()) {
            repo.api(::SharingApi).listInstances()
        }.value
        val found: Instance? = list.shared.firstOrNull { it.id == instance && it.module == InstanceModule.SMART_HOME }
        return when (found?.permission) {
            Instance.Permission.EDIT -> HomeAccessInfo(HomeAccess.Edit, found.owner.name)
            Instance.Permission.OWNER -> HomeAccessInfo(HomeAccess.Owner, null)
            else -> HomeAccessInfo(HomeAccess.View, found?.owner?.name)
        }
    }

    /**
     * Reads GET /smart-home/events until cancelled, reconnecting with backoff. [onOpen] runs each time
     * the stream is up, [onClosed] each time it drops; [onEntity] gets every `state` event.
     * Stops for good on 401/403/404 (nothing to retry).
     */
    suspend fun stream(onOpen: () -> Unit, onClosed: () -> Unit, onEntity: (Entity) -> Unit) {
        var backoff = INITIAL_BACKOFF_MS
        while (currentCoroutineContext().isActive) {
            try {
                // `base` is read fresh each time: the active address can switch at runtime.
                repo.client.prepareGet(repo.base + "/smart-home/events") {
                    accept(ContentType.Text.EventStream)
                    instance?.let { parameter("instance", it) }
                    timeout {
                        requestTimeoutMillis = HttpTimeoutConfig.INFINITE_TIMEOUT_MS
                        socketTimeoutMillis = 90_000 // the server sends a heartbeat every 25 s
                    }
                }.execute { response ->
                    val status = response.status.value
                    if (status in 400..499) throw ApiException(status)
                    if (status !in 200..299) throw ApiException(status)
                    onOpen()
                    backoff = INITIAL_BACKOFF_MS
                    val channel = response.bodyAsChannel()
                    val parser = SseParser()
                    while (true) {
                        val line = channel.readUTF8Line() ?: break
                        val ev = parser.feed(line) ?: continue
                        if (ev.event == "state") decodeEntity(ev.data)?.let(onEntity)
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                onClosed()
                if (e.status in 400..499) return
            } catch (e: Exception) {
                // network drop or timeout: fall through to the backoff
            }
            onClosed()
            delay(backoff)
            backoff = nextBackoff(backoff)
        }
    }

    companion object {
        const val INITIAL_BACKOFF_MS = 1_000L
        const val MAX_BACKOFF_MS = 30_000L
        fun nextBackoff(previous: Long): Long = (previous * 2).coerceAtMost(MAX_BACKOFF_MS)
    }
}

fun decodeEntity(data: String): Entity? =
    try { NexusJson.decodeFromString(Entity.serializer(), data) } catch (_: Exception) { null }
