package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.infrastructure.HttpResponse
import io.github.liavnegev.nexus.api.infrastructure.wrap
import io.github.liavnegev.nexus.data.Repository
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.request.patch
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import kotlinx.serialization.json.JsonElement

/**
 * Calls the generated client does not cover (the build keeps only the strict, non-admin part of
 * the contract; server, apps, admin users, invites, audit and shares are not generated). Every
 * call goes through the shared client, so the bearer token, the 401 handling (`Repository.checked`)
 * and the runtime server address (`base`, read fresh per request) behave like the generated calls.
 * The results plug straight into `repo.cached(...)` and `repo.call { ... }`.
 */
internal class RawApi(val repo: Repository) {
    suspend inline fun <reified T : Any> get(path: String, query: Map<String, String> = emptyMap()): HttpResponse<T> =
        repo.client.get(repo.base + path) { query.forEach { (k, v) -> parameter(k, v) } }.wrap()

    suspend inline fun <reified T : Any> post(path: String, body: JsonElement? = null): HttpResponse<T> =
        repo.client.post(repo.base + path) {
            if (body != null) { contentType(ContentType.Application.Json); setBody(body) }
        }.wrap()

    suspend inline fun <reified T : Any> patch(path: String, body: JsonElement): HttpResponse<T> =
        repo.client.patch(repo.base + path) { contentType(ContentType.Application.Json); setBody(body) }.wrap()

    suspend inline fun <reified T : Any> put(path: String, body: JsonElement): HttpResponse<T> =
        repo.client.put(repo.base + path) { contentType(ContentType.Application.Json); setBody(body) }.wrap()

    suspend inline fun <reified T : Any> delete(path: String, body: JsonElement? = null): HttpResponse<T> =
        repo.client.delete(repo.base + path) {
            if (body != null) { contentType(ContentType.Application.Json); setBody(body) }
        }.wrap()

    /** A plain-text answer (log streams). Errors (401, 4xx/5xx) throw like every other call. */
    suspend fun text(path: String, query: Map<String, String> = emptyMap()): String {
        val r = repo.client.get(repo.base + path) { query.forEach { (k, v) -> parameter(k, v) } }
        repo.checked(r.wrap<Unit>())
        return r.bodyAsText()
    }
}
