package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.infrastructure.HttpResponse
import io.github.liavnegev.nexus.api.infrastructure.wrap
import io.github.liavnegev.nexus.data.Repository
import io.ktor.client.request.parameter
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpMethod
import io.ktor.http.contentType
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Calls the API with a hand-written request where the generated client cannot do it: the
 * "loose" endpoints (shopping sections, snooze, finish, calendar state) that have no generated
 * operation, and PATCH bodies that must carry an explicit `null` (the generated models drop nulls).
 * The base address and client are read per call, so a switch of the server address is followed.
 */
internal class M1Raw(@PublishedApi internal val repo: Repository) {
    suspend inline fun <reified T : Any> send(
        method: HttpMethod,
        path: String,
        instance: String? = null,
        body: JsonElement? = null,
        query: Map<String, String> = emptyMap(),
    ): HttpResponse<T> {
        val (base, client) = repo.api { b, c -> b to c }
        val response = client.request(base + path) {
            this.method = method
            if (instance != null) parameter("instance", instance)
            for ((k, v) in query) parameter(k, v)
            if (body != null) {
                contentType(ContentType.Application.Json)
                setBody(body)
            }
        }
        return response.wrap<T>()
    }
}

/** A JSON object where a Kotlin null becomes an explicit JSON null (sent as such). */
internal fun jsonOf(vararg fields: Pair<String, Any?>): JsonObject = JsonObject(
    fields.associate { (k, v) ->
        k to when (v) {
            null -> JsonNull
            is JsonElement -> v
            is Boolean -> JsonPrimitive(v)
            is Number -> JsonPrimitive(v)
            else -> JsonPrimitive(v.toString())
        }
    },
)
