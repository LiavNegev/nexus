package io.github.liavnegev.nexus.data

import io.github.liavnegev.nexus.platform.KeyValueStore

enum class LanguageChoice(val id: String) { System("system"), Hebrew("he"), English("en") }
enum class ThemeChoice(val id: String) { System("system"), Light("light"), Dark("dark") }

/** User preferences. Server address, language and theme; nothing secret lives here. */
class Prefs(private val store: KeyValueStore) {
    var serverUrl: String?
        get() = store.get("server_url")
        set(v) { if (v == null) store.remove("server_url") else store.put("server_url", v) }

    var language: LanguageChoice
        get() = LanguageChoice.entries.firstOrNull { it.id == store.get("language") } ?: LanguageChoice.System
        set(v) = store.put("language", v.id)

    var theme: ThemeChoice
        get() = ThemeChoice.entries.firstOrNull { it.id == store.get("theme") } ?: ThemeChoice.System
        set(v) = store.put("theme", v.id)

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
