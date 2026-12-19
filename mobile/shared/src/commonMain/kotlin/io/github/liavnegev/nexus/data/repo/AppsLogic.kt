package io.github.liavnegev.nexus.data.repo

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/* Pure logic of the Apps page. */

val APP_CATEGORIES = listOf("media", "home", "files", "tools")

fun isJobActive(job: AppJob?): Boolean = job != null && (job.status == "queued" || job.status == "running")

/** The store keeps polling fast while any job is running (web `useStore`). */
fun anyJobActive(apps: List<StoreApp>): Boolean = apps.any { isJobActive(it.job) }

/** Category chip + search box, over name, taglines and the description in the shown language. */
fun filterApps(apps: List<StoreApp>, category: String?, query: String, lang: String): List<StoreApp> {
    val needle = query.trim().lowercase()
    return apps.filter { a ->
        (category == null || a.category == category) &&
            (needle.isEmpty() || listOf(a.name, a.tagline.he, a.tagline.en, a.description.pick(lang)).any { it.lowercase().contains(needle) })
    }
}

/** Installed means there is an install that did not fail (a failed one is offered for retry). */
fun isInstalled(app: StoreApp): Boolean = app.install != null && app.install.status != "failed"

/** Host part of the server address: "http://192.168.1.100:3080/api/v1" -> "192.168.1.100". */
fun hostOf(base: String): String {
    val noScheme = base.substringAfter("://")
    val authority = noScheme.substringBefore('/')
    return if (authority.startsWith("[")) authority.substringBefore(']') + "]" else authority.substringBefore(':')
}

/** An installed app's own address: same host the phone reaches Nexus on, the app's port (web `useAppUrl`). */
fun appAddress(base: String, port: Int): String = "http://${hostOf(base)}:$port"

/** Starting values for the install form: a password stays empty, others use the catalog default. */
fun defaultFieldValues(fields: List<AppField>): Map<String, FieldValue> =
    fields.associate { f ->
        f.key to when (f.type) {
            "password" -> FieldValue.Text("")
            "boolean" -> FieldValue.Flag((f.default as? JsonPrimitive)?.booleanOrNull ?: false)
            else -> FieldValue.Text((f.default as? JsonPrimitive)?.contentOrNull ?: "")
        }
    }

sealed interface FieldValue {
    data class Text(val value: String) : FieldValue
    data class Flag(val value: Boolean) : FieldValue
}

fun FieldValue.toJson(): JsonElement = when (this) {
    is FieldValue.Text -> JsonPrimitive(value)
    is FieldValue.Flag -> JsonPrimitive(value)
}

/** Install form is complete when each password field meets its minimum length. */
fun installFormValid(fields: List<AppField>, values: Map<String, FieldValue>): Boolean = fields.all { f ->
    f.type != "password" || ((values[f.key] as? FieldValue.Text)?.value?.length ?: 0) >= (f.minLength ?: 1)
}

/** Deleting data needs the app's name typed back (case-insensitive), as on the web. */
fun uninstallNameOk(deleteData: Boolean, typed: String, appName: String): Boolean =
    !deleteData || typed.trim().equals(appName, ignoreCase = true)

/** Port box: empty = default, otherwise 1024..65535. Returns null when invalid. */
fun parsePort(text: String): Result<Int?> {
    val t = text.trim()
    if (t.isEmpty()) return Result.success(null)
    val n = t.toIntOrNull()
    return if (n != null && n in 1024..65535) Result.success(n) else Result.failure(IllegalArgumentException("invalid_port"))
}
