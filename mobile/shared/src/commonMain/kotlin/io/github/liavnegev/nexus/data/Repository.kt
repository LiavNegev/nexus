package io.github.liavnegev.nexus.data

import io.github.liavnegev.nexus.api.apis.AdminApi
import io.github.liavnegev.nexus.api.apis.AuthApi
import io.github.liavnegev.nexus.api.apis.CalendarApi
import io.github.liavnegev.nexus.api.apis.ShoppingApi
import io.github.liavnegev.nexus.api.apis.SharingApi
import io.github.liavnegev.nexus.api.apis.SmartHomeApi
import io.github.liavnegev.nexus.api.apis.SpacesApi
import io.github.liavnegev.nexus.api.apis.SystemApi
import io.github.liavnegev.nexus.api.apis.TasksApi
import io.github.liavnegev.nexus.api.infrastructure.HttpResponse
import io.github.liavnegev.nexus.api.models.AdminSettings
import io.github.liavnegev.nexus.api.models.AdminSettingsUpdate
import io.github.liavnegev.nexus.api.models.AdminSettingsUpdateRegistration
import io.github.liavnegev.nexus.api.models.Brief
import io.github.liavnegev.nexus.api.models.BriefModule
import io.github.liavnegev.nexus.api.models.EmailChange
import io.github.liavnegev.nexus.api.models.EmailChangeResult
import io.github.liavnegev.nexus.api.models.EntityAction
import io.github.liavnegev.nexus.api.models.ListBriefs200Response
import io.github.liavnegev.nexus.api.models.MeUpdate
import io.github.liavnegev.nexus.api.models.PasswordChange
import io.github.liavnegev.nexus.api.models.RegistrationMode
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
import io.ktor.client.request.patch
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.http.HttpHeaders
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.serializer

/** Thrown when the server answers 401: the token is gone or revoked. */
class UnauthorizedException : Exception("unauthorized")

/**
 * A non-success HTTP answer that is not a 401. [code] is the server's `{error}` value when the
 * screen needs to tell answers apart (e.g. 409 username_taken); [reasons] holds the
 * `{reasons}` list of a weak-password answer.
 */
class ApiException(val status: Int, val code: String? = null, val reasons: List<String> = emptyList()) : Exception("HTTP $status")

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
    private val admin = AdminApi(base, client)

    fun close() = client.close()

    private suspend fun <T : Any> call(block: suspend () -> HttpResponse<T>): T = checked(block()).body()

    private suspend fun <T : Any> checked(r: HttpResponse<T>): HttpResponse<T> {
        if (r.status == 401) { onUnauthorized(); throw UnauthorizedException() }
        if (!r.success) throw errorOf(r.status, r.response)
        return r
    }

    /** Reads `{error, reasons}` from a failed answer, so forms can say what went wrong. */
    private suspend fun errorOf(status: Int, response: io.ktor.client.statement.HttpResponse): ApiException {
        val body = try { NexusJson.parseToJsonElement(response.bodyAsText()) as? JsonObject } catch (_: Exception) { null }
        val code = (body?.get("error") as? JsonPrimitive)?.contentOrNull
        val reasons = (body?.get("reasons") as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
        return ApiException(status, code, reasons)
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

    // ---- briefs (ADR-020): the home screen's tiles, then one call per card ----

    suspend fun briefTiles(): Loaded<ListBriefs200Response> = cached("briefs", ListBriefs200Response.serializer()) { system.listBriefs() }

    suspend fun brief(module: BriefModule, instanceId: String?): Loaded<Brief> =
        cached("brief.${module.value}.${instanceId ?: "own"}", Brief.serializer()) { system.getBrief(module, instanceId) }

    // ---- settings (ADR-021); never cached ----

    /**
     * Name and username. Sent as raw JSON because "no username" must reach the server as an
     * explicit null, and the generated model leaves nulls out.
     */
    suspend fun updateProfile(name: String, username: String?): MeResponse {
        val body = JsonObject(mapOf("name" to JsonPrimitive(name), "username" to (username?.let { JsonPrimitive(it) } ?: JsonNull)))
        val r = client.patch("$base/me") { contentType(ContentType.Application.Json); setBody(body) }
        if (r.status.value == 401) { onUnauthorized(); throw UnauthorizedException() }
        if (r.status.value !in 200..299) throw errorOf(r.status.value, r)
        return NexusJson.decodeFromString(MeResponse.serializer(), r.bodyAsText())
    }

    suspend fun updateDisplay(update: MeUpdate): MeResponse = call { system.updateMe(update) }

    suspend fun changeEmail(email: String, currentPassword: String): EmailChangeResult =
        call { system.changeMyEmail(EmailChange(email = email, currentPassword = currentPassword)) }

    /**
     * Changes the password. The server ends every session of this user, the app's included, and
     * hands back a fresh token in `set-auth-token`: the caller must store it, or the next call
     * would sign the app out. Returns that token (null if the server sent none).
     */
    suspend fun changePassword(currentPassword: String, newPassword: String): String? {
        val r = checked(system.changeMyPassword(PasswordChange(currentPassword = currentPassword, newPassword = newPassword)))
        return r.headers.entries.firstOrNull { it.key.equals("set-auth-token", ignoreCase = true) }?.value?.firstOrNull()
    }

    suspend fun adminSettings(): AdminSettings = call { admin.getAdminSettings() }

    suspend fun setRegistrationMode(mode: RegistrationMode): AdminSettings =
        call { admin.updateAdminSettings(AdminSettingsUpdate(registration = AdminSettingsUpdateRegistration(mode = mode))) }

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
