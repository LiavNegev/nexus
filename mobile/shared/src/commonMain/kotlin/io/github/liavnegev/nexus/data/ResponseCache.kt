package io.github.liavnegev.nexus.data

import io.github.liavnegev.nexus.platform.KeyValueStore
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

@Serializable
data class CacheEntry(val savedAtMs: Long, val body: String)

/**
 * Last-successful-response cache (spaces, layouts, widget data, /me, /instances).
 *
 * Why not SQLDelight: the data is a handful of whole JSON documents that are always read and
 * replaced as a unit, never queried. A key-value file store needs no extra dependency, no
 * schema migrations and no code generation, and works unchanged on iOS later.
 */
class ResponseCache(
    private val store: KeyValueStore,
    private val scope: String,
    private val nowMs: () -> Long,
) {
    private fun k(key: String) = "cache.$scope.$key"

    fun put(key: String, body: String) {
        store.put(k(key), Json.encodeToString(CacheEntry.serializer(), CacheEntry(nowMs(), body)))
    }

    fun get(key: String): CacheEntry? {
        val raw = store.get(k(key)) ?: return null
        return try {
            Json.decodeFromString(CacheEntry.serializer(), raw)
        } catch (e: Exception) {
            store.remove(k(key)); null // corrupt entry: treat as a miss
        }
    }

    fun clear() = store.clear()
}
