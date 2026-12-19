package io.github.liavnegev.nexus.update

import io.ktor.client.HttpClient
import io.ktor.client.request.header
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import kotlinx.coroutines.CancellationException

/** Tells the server this device's push token (PUT /api/v1/me/devices). Only when signed in. */
class DeviceRegistrar(private val client: HttpClient, private val env: UpdateEnvironment) {
    /** Returns true when the server accepted the token. Never throws (except cancellation). */
    suspend fun register(pushToken: String, appVersionCode: Long): Boolean {
        val origin = env.currentOrigin() ?: return false
        val bearer = env.token() ?: return false
        return try {
            val body = """{"platform":"android","pushToken":${quote(pushToken)},"appVersionCode":$appVersionCode}"""
            val r = client.put(origin.trimEnd('/') + "/api/v1/me/devices") {
                header(HttpHeaders.Authorization, "Bearer $bearer")
                contentType(ContentType.Application.Json)
                setBody(body)
            }
            r.bodyAsText() // drain
            r.status.value in 200..299
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            false
        }
    }

    private fun quote(s: String) = buildString {
        append('"')
        for (c in s) when {
            c == '"' || c == '\\' -> append('\\').append(c)
            c.code < 0x20 -> append("\\u" + c.code.toString(16).padStart(4, '0'))
            else -> append(c)
        }
        append('"')
    }
}
