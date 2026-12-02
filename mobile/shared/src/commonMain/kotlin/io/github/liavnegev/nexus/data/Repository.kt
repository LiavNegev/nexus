package io.github.liavnegev.nexus.data

import io.github.liavnegev.nexus.api.apis.AuthApi
import io.github.liavnegev.nexus.api.apis.CalendarApi
import io.github.liavnegev.nexus.api.apis.ShoppingApi
import io.github.liavnegev.nexus.api.apis.SharingApi
import io.github.liavnegev.nexus.api.apis.SmartHomeApi
import io.github.liavnegev.nexus.api.apis.SpacesApi
import io.github.liavnegev.nexus.api.apis.SystemApi
import io.github.liavnegev.nexus.api.apis.TasksApi
import io.github.liavnegev.nexus.api.infrastructure.HttpResponse
import io.github.liavnegev.nexus.api.models.EntityAction
import io.github.liavnegev.nexus.api.models.Entity
import io.github.liavnegev.nexus.api.models.GetWidgetDataRequest
import io.github.liavnegev.nexus.api.models.LayoutBlock
import io.github.liavnegev.nexus.api.models.ListInstances200Response
import io.github.liavnegev.nexus.api.models.ListModules200Response
import io.github.liavnegev.nexus.api.models.ListSpaces200Response
import io.github.liavnegev.nexus.api.models.MeResponse
import io.github.liavnegev.nexus.api.models.MobileTokenRequest
import io.github.liavnegev.nexus.api.models.MobileTokenResponse
import io.github.liavnegev.nexus.api.models.ShoppingState
import io.github.liavnegev.nexus.api.models.Space
import io.github.liavnegev.nexus.api.models.Task
import io.github.liavnegev.nexus.api.models.TaskPatch
import io.github.liavnegev.nexus.api.models.WidgetData
import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.defaultRequest
import io.ktor.client.request.header
import io.ktor.http.HttpHeaders
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.serializer

/** Thrown when the server answers 401: the token is gone or revoked. */
class UnauthorizedException : Exception("unauthorized")

/** A non-success HTTP answer that is not a 401. */
class ApiException(val status: Int) : Exception("HTTP $status")

/** Data plus, when it came from the offline cache, the time it was last fetched successfully. */
data class Loaded<T>(val value: T, val offlineSinceMs: Long? = null)

val NexusJson = Json {
    ignoreUnknownKeys = true
    isLenient = true
    encodeDefaults = false
}

fun buildHttpClient(engine: HttpClientEngine?, token: () -> String?): HttpClient {
    val config: io.ktor.client.HttpClientConfig<*>.() -> Unit = {
        install(ContentNegotiation) { json(NexusJson) }
        install(HttpTimeout) {
            requestTimeoutMillis = 20_000
            connectTimeoutMillis = 8_000
        }
        defaultRequest {
            token()?.let { header(HttpHeaders.Authorization, "Bearer $it") }
        }
    }
    return if (engine != null) HttpClient(engine, config) else HttpClient(config)
}

/**
 * Everything the screens need from the server, on top of the generated client. Adds: bearer
 * auth, 401 handling, and "serve last good response when the network fails".
 */
class Repository(
    serverUrl: String,
    private val cache: ResponseCache,
    private val onUnauthorized: () -> Unit,
    token: () -> String?,
    engine: HttpClientEngine? = null,
) {
    private val client = buildHttpClient(engine, token)
    private val base = serverUrl.trimEnd('/') + "/api/v1"
    private val system = SystemApi(base, client)
    private val sharing = SharingApi(base, client)
    private val spaces = SpacesApi(base, client)
    private val shopping = ShoppingApi(base, client)
    private val tasks = TasksApi(base, client)
    private val smartHome = SmartHomeApi(base, client)
    private val auth = AuthApi(base, client)

    fun close() = client.close()

    private suspend fun <T : Any> call(block: suspend () -> HttpResponse<T>): T {
        val r = block()
        if (r.status == 401) { onUnauthorized(); throw UnauthorizedException() }
        if (!r.success) throw ApiException(r.status)
        return r.body()
    }

    private suspend fun <T : Any> cached(key: String, serializer: KSerializer<T>, fetch: suspend () -> HttpResponse<T>): Loaded<T> {
        try {
            val v = call(fetch)
            cache.put(key, NexusJson.encodeToString(serializer, v))
            return Loaded(v)
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            // 4xx (e.g. 404 for a space deleted or no longer shared) is an answer, not an outage.
            if (e.status in 400..499) { throw e }
            return fallback(key, serializer, e)
        } catch (e: Exception) {
            return fallback(key, serializer, e)
        }
    }

    private fun <T : Any> fallback(key: String, serializer: KSerializer<T>, cause: Exception): Loaded<T> {
        val entry = cache.get(key) ?: throw cause
        return try {
            Loaded(NexusJson.decodeFromString(serializer, entry.body), entry.savedAtMs)
        } catch (_: Exception) {
            throw cause
        }
    }

    suspend fun me(): Loaded<MeResponse> = cached("me", MeResponse.serializer()) { system.getMe() }
    suspend fun modules(): Loaded<ListModules200Response> = cached("modules", ListModules200Response.serializer()) { system.listModules() }
    suspend fun instances(): Loaded<ListInstances200Response> = cached("instances", ListInstances200Response.serializer()) { sharing.listInstances() }
    suspend fun spaces(): Loaded<ListSpaces200Response> = cached("spaces", ListSpaces200Response.serializer()) { spaces.listSpaces() }
    suspend fun space(id: String): Loaded<Space> = cached("space.$id", Space.serializer()) { spaces.getSpace(id) }

    suspend fun widgetData(spaceId: String, blocks: List<LayoutBlock>): Loaded<Map<String, WidgetData>> {
        val l = cached("widgets.$spaceId", io.github.liavnegev.nexus.api.models.GetWidgetData200Response.serializer()) {
            spaces.getWidgetData(GetWidgetDataRequest(blocks))
        }
        return Loaded(l.value.data, l.offlineSinceMs)
    }

    // ---- writes (never cached; the caller refreshes widget data afterwards) ----

    suspend fun setShoppingState(instanceId: String?, itemId: String, state: String): ShoppingState =
        call { shopping.updateShoppingItem(itemId, mapOf("state" to JsonPrimitive(state)), instanceId) }

    suspend fun setTaskCompleted(instanceId: String?, task: Task, completed: Boolean): Task =
        call {
            tasks.updateTask(
                task.listId, task.id,
                TaskPatch(status = if (completed) TaskPatch.Status.COMPLETED else TaskPatch.Status.NEEDS_ACTION),
                instanceId,
            )
        }

    suspend fun runEntityAction(instanceId: String?, entityId: String, action: String): Entity =
        call { smartHome.runEntityAction(entityId, EntityAction(action = EntityActionKind.of(action)), instanceId) }

    // ---- auth ----

    suspend fun exchangeCode(code: String, verifier: String): MobileTokenResponse {
        val r = auth.exchangeMobileCode(
            MobileTokenRequest(
                grantType = MobileTokenRequest.GrantType.AUTHORIZATION_CODE,
                code = code,
                codeVerifier = verifier,
                clientId = MobileTokenRequest.ClientId.NEXUS_ANDROID,
                redirectUri = MobileTokenRequest.RedirectUri.NEXUS_COLON_SLASH_SLASH_AUTH,
            ),
        )
        if (!r.success) throw ApiException(r.status)
        return r.body()
    }

    suspend fun revoke() {
        try { auth.revokeMobileToken() } catch (_: Exception) { /* best effort; the local token is deleted anyway */ }
    }

    companion object {
        /** GET /health without credentials. Returns true only for a Nexus-shaped `{status:"ok"}`. */
        suspend fun checkHealth(serverUrl: String, engine: HttpClientEngine? = null): HealthCheck {
            val c = buildHttpClient(engine) { null }
            try {
                val r = try {
                    SystemApi(serverUrl.trimEnd('/') + "/api/v1", c).getHealth()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    return HealthCheck.Unreachable
                }
                if (r.status == 503) return HealthCheck.Unreachable // reachable but its database is down
                if (!r.success) return HealthCheck.NotNexus
                return try {
                    // Parsing doubles as the "is this really Nexus" check: HTML or a different JSON shape fails here.
                    if (r.body().status == io.github.liavnegev.nexus.api.models.Health.Status.OK) HealthCheck.Ok else HealthCheck.NotNexus
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    HealthCheck.NotNexus
                }
            } finally {
                c.close()
            }
        }
    }
}

enum class HealthCheck { Ok, NotNexus, Unreachable }

private object EntityActionKind {
    fun of(action: String): EntityAction.Action =
        EntityAction.Action.entries.first { it.value == action }
}
