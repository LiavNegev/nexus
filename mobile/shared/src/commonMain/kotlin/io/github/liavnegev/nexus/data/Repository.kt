package io.github.liavnegev.nexus.data

import io.github.liavnegev.nexus.api.apis.AdminApi
import io.github.liavnegev.nexus.api.apis.AuthApi
import io.github.liavnegev.nexus.api.apis.CalendarApi
import io.github.liavnegev.nexus.api.apis.SharingApi
import io.github.liavnegev.nexus.api.apis.SystemApi
import io.github.liavnegev.nexus.api.infrastructure.HttpResponse
import io.github.liavnegev.nexus.api.models.AdminSettings
import io.github.liavnegev.nexus.api.models.AdminSettingsUpdate
import io.github.liavnegev.nexus.api.models.AdminSettingsUpdateRegistration
import io.github.liavnegev.nexus.api.models.Brief
import io.github.liavnegev.nexus.api.models.BriefModule
import io.github.liavnegev.nexus.api.models.EmailChange
import io.github.liavnegev.nexus.api.models.EmailChangeResult
import io.github.liavnegev.nexus.api.models.ListBriefs200Response
import io.github.liavnegev.nexus.api.models.MeUpdate
import io.github.liavnegev.nexus.api.models.PasswordChange
import io.github.liavnegev.nexus.api.models.RegistrationMode
import io.github.liavnegev.nexus.api.models.ListInstances200Response
import io.github.liavnegev.nexus.api.models.ListModules200Response
import io.github.liavnegev.nexus.api.models.MeResponse
import io.github.liavnegev.nexus.api.models.MobileLoginRequest
import io.github.liavnegev.nexus.api.models.MobileTwoFactorRequest
import io.github.liavnegev.nexus.api.models.MobileTokenResponse
import io.github.liavnegev.nexus.api.models.TaskPatch
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.plugin
import io.ktor.client.plugins.HttpRequestTimeoutException
import io.ktor.client.plugins.HttpSend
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
import io.ktor.http.HttpMethod
import io.ktor.serialization.kotlinx.json.json
import io.ktor.http.Url
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.io.IOException
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.serializer
import kotlin.concurrent.Volatile
import kotlin.time.Clock

/** Thrown when the server answers 401: the token is gone or revoked. */
class UnauthorizedException : Exception("unauthorized")

/**
 * A non-success HTTP answer that is not a 401. [code] is the server's `{error}` value when the
 * screen needs to tell answers apart (e.g. 409 username_taken); [reasons] holds the
 * `{reasons}` list of a weak-password answer.
 */
class ApiException(
    val status: Int,
    val code: String? = null,
    val reasons: List<String> = emptyList(),
    /** `Retry-After` of a 429, in seconds, when the server sent one. */
    val retryAfterSeconds: Int? = null,
) : Exception("HTTP $status")

/** Data plus, when it came from the offline cache, the time it was last fetched successfully. */
data class Loaded<T>(val value: T, val offlineSinceMs: Long? = null)

val NexusJson = Json {
    ignoreUnknownKeys = true
    isLenient = true
    encodeDefaults = false
}

/** True for "could not talk to the server" (as opposed to the server answering with an error). */
internal fun isNetworkError(e: Throwable): Boolean =
    e is IOException || e is HttpRequestTimeoutException || (e.cause?.let { it !== e && isNetworkError(it) } ?: false)

/**
 * [connection] adds the second half of automatic switching (ADR-025 point 3): when a request
 * fails with a network error, the addresses are probed again and the request is sent once more
 * to the newly chosen one. Health checks pass no connection and are never retried.
 */
fun buildHttpClient(engine: HttpClientEngine?, connection: ConnectionManager? = null, token: () -> String?): HttpClient {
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
    val client = if (engine != null) HttpClient(engine, config) else HttpClient(config)
    if (connection != null) {
        client.plugin(HttpSend).intercept { request ->
            val origin = request.url.build().let { "${it.protocol.name}://${it.host}" + (if (it.specifiedPort != 0) ":${it.specifiedPort}" else "") }
            try {
                execute(request)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!isNetworkError(e)) throw e
                val next = connection.reprobeAfterFailure(origin) ?: throw e
                val u = Url(next)
                request.url.protocol = u.protocol
                request.url.host = u.host
                request.url.port = u.specifiedPort
                execute(request)
            }
        }
    }
    return client
}

/**
 * Everything the screens need from the server, on top of the generated client. Adds: bearer
 * auth, 401 handling, and "serve last good response when the network fails".
 */
class Repository(
    val connection: ConnectionManager,
    private val cache: ResponseCache,
    private val onUnauthorized: () -> Unit,
    token: () -> String?,
    engine: HttpClientEngine? = null,
    private val clock: () -> Long = { Clock.System.now().toEpochMilliseconds() },
) {
    /** One fixed address; the single-server shape the first version had. */
    constructor(
        serverUrl: String,
        cache: ResponseCache,
        onUnauthorized: () -> Unit,
        token: () -> String?,
        engine: HttpClientEngine? = null,
        clock: () -> Long = { Clock.System.now().toEpochMilliseconds() },
    ) : this(ConnectionManager(listOf(serverUrl), engine), cache, onUnauthorized, token, engine, clock)

    internal val client = buildHttpClient(engine, connection, token).also { c ->
        // Any write (POST, PATCH, PUT, DELETE) makes the in-memory answers stale: the next read
        // goes to the server. Only a counter is touched here, so it is safe from any thread.
        c.plugin(HttpSend).intercept { request ->
            if (request.method != HttpMethod.Get) writeEpoch++
            execute(request)
        }
    }

    /*
     * In-memory answers, for instant screens (the same idea as the web's 5-minute router cache).
     * Every answer cached() reads is kept here. When a screen opens (markEntry, called on every
     * navigation) its reads within ENTRY_WINDOW_MS are served from here if younger than FRESH_MS,
     * so moving between screens shows the data at once, with no loader and no request. Every
     * other read (polls, pull to refresh, the 5-minute refresh, the read after a write) goes to
     * the server as before. A write anywhere drops every entry (writeEpoch). Offline, entries and
     * then the disk cache are served at once, without waiting for a request that cannot succeed.
     * The map itself is only touched from the UI thread, where the screens' coroutines run.
     */
    private class MemoryEntry(val value: Any, val atMs: Long, val offlineSinceMs: Long?, val epoch: Int)
    private val memory = HashMap<String, MemoryEntry>()
    private var entryAtMs = Long.MIN_VALUE / 2
    @Volatile private var writeEpoch = 0

    /** Reads now waiting for the server (the startup splash waits until this is 0). */
    var inFlight by mutableIntStateOf(0)
        private set
    /** True after a read could not reach the server; cleared by the next answer or [tryOnline]. */
    var offline by mutableStateOf(false)
        private set
    /** When the last answer came from the server, for "last updated" while offline. */
    var lastOnlineMs: Long? by mutableStateOf(null)
        private set

    /** A screen is opening: its reads in the next moment may come from memory. */
    fun markEntry() { entryAtMs = clock() }

    /** Forgets every in-memory answer (sign-out). */
    fun clearMemory() { memory.clear(); entryAtMs = Long.MIN_VALUE / 2 }

    /** The next reads go to the server again, not to memory (a refresh, or the server answered a health check). */
    fun tryOnline() { offline = false; entryAtMs = Long.MIN_VALUE / 2 }

    /** Counts a load that does not go through [cached] as [inFlight], so a refresh waits for it too. */
    internal suspend fun <T> tracked(block: suspend () -> T): T {
        inFlight++
        try { return block() } finally { inFlight-- }
    }

    /** API root of the address in use right now; read per request, so a switch applies at once. */
    internal val base: String
        get() = (connection.activeOrigin ?: connection.origins.firstOrNull() ?: "http://invalid.invalid").trimEnd('/') + "/api/v1"

    private val system get() = SystemApi(base, client)
    private val sharing get() = SharingApi(base, client)
    private val auth get() = AuthApi(base, client)
    private val admin get() = AdminApi(base, client)

    fun close() = client.close()

    /**
     * Builds a generated API class (e.g. `api(::ShoppingApi)`) on this repository's client, for
     * the per-module repositories in `data/repo/` (ADR-025).
     */
    internal fun <A> api(factory: (String, HttpClient) -> A): A = factory(base, client) // built per call: `base` follows the active address

    internal suspend fun <T : Any> call(block: suspend () -> HttpResponse<T>): T = checked(block()).body()

    internal suspend fun <T : Any> checked(r: HttpResponse<T>): HttpResponse<T> {
        if (r.status == 401) { onUnauthorized(); throw UnauthorizedException() }
        if (!r.success) throw errorOf(r.status, r.response)
        return r
    }

    /** Reads `{error, reasons}` from a failed answer, so forms can say what went wrong. */
    private suspend fun errorOf(status: Int, response: io.ktor.client.statement.HttpResponse): ApiException {
        val body = try { NexusJson.parseToJsonElement(response.bodyAsText()) as? JsonObject } catch (_: Exception) { null }
        val code = (body?.get("error") as? JsonPrimitive)?.contentOrNull
        val reasons = (body?.get("reasons") as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
        return ApiException(status, code, reasons, response.headers[HttpHeaders.RetryAfter]?.trim()?.toIntOrNull())
    }

    internal suspend fun <T : Any> cached(key: String, serializer: KSerializer<T>, fetch: suspend () -> HttpResponse<T>): Loaded<T> {
        val now = clock()
        val mem = memory[key]?.takeIf { it.epoch == writeEpoch }
        if (mem != null && (offline || (now - entryAtMs <= ENTRY_WINDOW_MS && now - mem.atMs <= FRESH_MS))) {
            @Suppress("UNCHECKED_CAST")
            return Loaded(mem.value as T, mem.offlineSinceMs)
        }
        if (offline) fromDisk(key, serializer)?.let { return it }
        inFlight++
        try {
            val v = call(fetch)
            cache.put(key, NexusJson.encodeToString(serializer, v))
            val at = clock()
            memory[key] = MemoryEntry(v, at, null, writeEpoch)
            offline = false
            lastOnlineMs = at
            return Loaded(v)
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            // 4xx (e.g. 404 for a space deleted or no longer shared) is an answer, not an outage.
            if (e.status in 400..499) { throw e }
            // 502-504: a proxy in front of the server answered for it, so the server is out of reach.
            if (e.status in 502..504) { offline = true; println("Nexus: server out of reach (HTTP ${e.status}) on $key") }
            return fallback(key, serializer, e)
        } catch (e: Exception) {
            // A read cancelled because its screen closed can surface from the HTTP engine as an
            // IOException ("Canceled"); that says nothing about the server, so it is not "offline".
            currentCoroutineContext().ensureActive()
            if (isNetworkError(e)) { offline = true; println("Nexus: server out of reach (${e::class.simpleName}) on $key") }
            return fallback(key, serializer, e)
        } finally {
            inFlight--
        }
    }

    private fun <T : Any> fallback(key: String, serializer: KSerializer<T>, cause: Exception): Loaded<T> =
        fromDisk(key, serializer) ?: throw cause

    /** The last good answer saved on the phone, kept in memory too so the next screen opens at once. */
    private fun <T : Any> fromDisk(key: String, serializer: KSerializer<T>): Loaded<T>? {
        val entry = cache.get(key) ?: return null
        val value = try { NexusJson.decodeFromString(serializer, entry.body) } catch (_: Exception) { return null }
        memory[key] = MemoryEntry(value, clock(), entry.savedAtMs, writeEpoch)
        return Loaded(value, entry.savedAtMs)
    }

    suspend fun me(): Loaded<MeResponse> = cached("me", MeResponse.serializer()) { system.getMe() }
    suspend fun modules(): Loaded<ListModules200Response> = cached("modules", ListModules200Response.serializer()) { system.listModules() }
    suspend fun instances(): Loaded<ListInstances200Response> = cached("instances", ListInstances200Response.serializer()) { sharing.listInstances() }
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

    suspend fun adminSettings(): AdminSettings = tracked { call { admin.getAdminSettings() } }

    suspend fun setRegistrationMode(mode: RegistrationMode): AdminSettings =
        call { admin.updateAdminSettings(AdminSettingsUpdate(registration = AdminSettingsUpdateRegistration(mode = mode))) }

    // ---- auth ----

    /** Step 1 of in-app sign-in (ADR-025 point 2): a token, or a challenge to answer with a 2FA code. */
    suspend fun mobileLogin(email: String, password: String): LoginOutcome {
        val r = auth.mobileLogin(MobileLoginRequest(email = email, password = password, clientId = MobileLoginRequest.ClientId.NEXUS_ANDROID))
        if (!r.success) throw errorOf(r.status, r.response)
        val b = r.body()
        if (b.twoFactorRequired) return LoginOutcome.TwoFactor(b.challenge ?: throw ApiException(r.status, "invalid_response"))
        val token = b.accessToken
        val user = b.user
        if (token == null || user == null) throw ApiException(r.status, "invalid_response")
        return LoginOutcome.Token(token, user.name)
    }

    /** Step 2: the TOTP [code] or a [backupCode] (exactly one). */
    suspend fun mobileLoginTwoFactor(challenge: String, code: String? = null, backupCode: String? = null): LoginOutcome.Token {
        val r = auth.mobileLoginTwoFactor(MobileTwoFactorRequest(challenge = challenge, code = code, backupCode = backupCode))
        if (!r.success) throw errorOf(r.status, r.response)
        val b = r.body()
        return LoginOutcome.Token(b.accessToken, b.user.name)
    }

    suspend fun revoke() {
        try { auth.revokeMobileToken() } catch (_: Exception) { /* best effort; the local token is deleted anyway */ }
    }

    companion object {
        /** How long after a screen opens its reads may come from memory. */
        const val ENTRY_WINDOW_MS = 2_000L
        /** How old an in-memory answer may be and still open a screen without asking the server. */
        const val FRESH_MS = 5 * 60_000L

        /** GET /health without credentials. Returns true only for a Nexus-shaped `{status:"ok"}`. */
        suspend fun checkHealth(serverUrl: String, engine: HttpClientEngine? = null): HealthCheck {
            val c = buildHttpClient(engine) { null }
            try {
                val r = try {
                    SystemApi(serverUrl.trimEnd('/') + "/api/v1", c).getHealth()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    // Goes to logcat: the one clue when an address "cannot be reached" (no personal data).
                    println("Nexus: health check of $serverUrl failed: ${e::class.simpleName}: ${e.message}")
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
                // A caller-supplied engine (tests) is shared between checks; closing the client would close it for the next one.
                if (engine == null) c.close()
            }
        }
    }
}

enum class HealthCheck { Ok, NotNexus, Unreachable }


sealed interface LoginOutcome {
    data class Token(val accessToken: String, val userName: String) : LoginOutcome
    data class TwoFactor(val challenge: String) : LoginOutcome
}
