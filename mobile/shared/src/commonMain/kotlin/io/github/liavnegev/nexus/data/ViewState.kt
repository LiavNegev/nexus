package io.github.liavnegev.nexus.data

import io.github.liavnegev.nexus.platform.KeyValueStore
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** The screen the user was on and when the app was last in use there. */
@Serializable
data class LastScreen(val atMs: Long, val page: String, val instanceId: String? = null)

/** Reopening within this time returns to the last screen; later, the app opens Home. */
const val REOPEN_WINDOW_MS = 3 * 60 * 60_000L

/**
 * Where the user was, kept on this phone only: each screen's mode (tab, filter, open list, view)
 * and the last screen. It lives in its own store so signing out can clear all of it and nothing
 * else. A saved value is only a hint: readers check it against what exists now and fall back to
 * their default (see ui/Remembered.kt).
 */
class ViewState(private val store: KeyValueStore, private val nowMs: () -> Long) {
    // Read once, then served from memory: screens read these while composing.
    private val memory = mutableMapOf<String, String?>()

    fun get(key: String): String? = memory.getOrPut(key) { store.get(key) }

    fun put(key: String, value: String) {
        if (get(key) == value) return
        memory[key] = value
        store.put(key, value)
    }

    fun saveScreen(page: String, instanceId: String?) {
        put(SCREEN_KEY, Json.encodeToString(LastScreen.serializer(), LastScreen(nowMs(), page, instanceId)))
    }

    /** The app is still in use (or has just left the front): the window counts from now. */
    fun touchScreen() { savedScreen()?.let { saveScreen(it.page, it.instanceId) } }

    /** The last screen when it was in use less than [REOPEN_WINDOW_MS] ago, else null (open Home). */
    fun recentScreen(): LastScreen? = savedScreen()?.takeIf { nowMs() - it.atMs in 0 until REOPEN_WINDOW_MS }

    private fun savedScreen(): LastScreen? = get(SCREEN_KEY)?.let {
        try { Json.decodeFromString(LastScreen.serializer(), it) } catch (_: Exception) { null } // unreadable: none
    }

    fun clear() { memory.clear(); store.clear() }

    private companion object { const val SCREEN_KEY = "screen" }
}
