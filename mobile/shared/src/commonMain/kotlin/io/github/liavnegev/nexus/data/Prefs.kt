package io.github.liavnegev.nexus.data

import io.github.liavnegev.nexus.api.models.DateFormat
import io.github.liavnegev.nexus.api.models.TimeFormat
import io.github.liavnegev.nexus.api.models.WeekStart
import io.github.liavnegev.nexus.platform.KeyValueStore

enum class LanguageChoice(val id: String) { System("system"), Hebrew("he"), English("en") }
enum class ThemeChoice(val id: String) { System("system"), Light("light"), Dark("dark") }

/** User preferences. Server addresses, language and theme; nothing secret lives here. */
class Prefs(private val store: KeyValueStore) {
    /**
     * Saved server origins in order of preference (ADR-025 point 3): e.g. the LAN address and
     * the Tailscale one, all the same server. The old single `server_url` is moved into the list
     * the first time it is read, and its cache key is kept so the offline cache survives.
     */
    var servers: List<String>
        get() {
            store.get("server_urls")?.let { raw -> return raw.split('\n').filter { it.isNotBlank() } }
            val legacy = store.get("server_url") ?: return emptyList()
            store.put("server_urls", legacy)
            if (store.get("server_key") == null) store.put("server_key", serverKeyFor(legacy))
            store.remove("server_url")
            return listOf(legacy)
        }
        set(v) {
            if (v.isEmpty()) { store.remove("server_urls"); store.remove("server_url") }
            else store.put("server_urls", v.joinToString("\n"))
        }

    /**
     * Stable per-server id for the offline cache, fixed at setup. Not the address, so switching
     * between LAN and Tailscale keeps the cache.
     */
    var serverKey: String?
        get() { servers; return store.get("server_key") }
        set(v) { if (v == null) store.remove("server_key") else store.put("server_key", v) }

    var language: LanguageChoice
        get() = LanguageChoice.entries.firstOrNull { it.id == store.get("language") } ?: LanguageChoice.System
        set(v) = store.put("language", v.id)

    var theme: ThemeChoice
        get() = ThemeChoice.entries.firstOrNull { it.id == store.get("theme") } ?: ThemeChoice.System
        set(v) = store.put("theme", v.id)

    /** Kept on the phone too: a reminder names a time while the app is closed. */
    var display: DisplayPrefs
        get() = DisplayPrefs(
            TimeFormat.entries.firstOrNull { it.value == store.get("time_format") } ?: DisplayPrefs().timeFormat,
            DateFormat.entries.firstOrNull { it.value == store.get("date_format") } ?: DisplayPrefs().dateFormat,
            WeekStart.entries.firstOrNull { it.value == store.get("week_start") } ?: DisplayPrefs().weekStart,
        )
        set(v) {
            store.put("time_format", v.timeFormat.value)
            store.put("date_format", v.dateFormat.value)
            store.put("week_start", v.weekStart.value)
        }

    /** Locale reported by the server's /me, used as the default while language == System. */
    var serverLocale: String?
        get() = store.get("server_locale")
        set(v) { if (v == null) store.remove("server_locale") else store.put("server_locale", v) }
}

/**
 * The UI language: an explicit choice wins; "system" uses the account's locale from /me when
 * known, otherwise the device language (Hebrew or English; anything else falls back to English).
 */
fun resolveLanguage(choice: LanguageChoice, serverLocale: String?, deviceLanguage: String): String = when (choice) {
    LanguageChoice.Hebrew -> "he"
    LanguageChoice.English -> "en"
    LanguageChoice.System -> serverLocale?.takeIf { it == "he" || it == "en" }
        ?: if (deviceLanguage == "he" || deviceLanguage == "iw") "he" else "en"
}

/** Cache key derived from an origin: its letters and digits, last 40. */
fun serverKeyFor(origin: String): String = origin.filter { it.isLetterOrDigit() }.takeLast(40)
