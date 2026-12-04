package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.data.LanguageChoice
import io.github.liavnegev.nexus.data.Prefs
import io.github.liavnegev.nexus.data.ResponseCache
import io.github.liavnegev.nexus.data.ThemeChoice
import io.github.liavnegev.nexus.data.resolveLanguage
import io.github.liavnegev.nexus.ui.directionFor
import androidx.compose.ui.unit.LayoutDirection
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class CacheAndPrefsTest {
    @Test fun cacheRoundTripAndOverwrite() {
        var now = 1_000L
        val store = FakeStore()
        val cache = ResponseCache(store, "srv", { now })
        assertNull(cache.get("briefs"))
        cache.put("briefs", """{"briefs":[]}""")
        assertEquals(1_000L, cache.get("briefs")?.savedAtMs)
        assertEquals("""{"briefs":[]}""", cache.get("briefs")?.body)
        now = 5_000L
        cache.put("briefs", """{"briefs":[1]}""")
        assertEquals(5_000L, cache.get("briefs")?.savedAtMs)
        assertEquals("""{"briefs":[1]}""", cache.get("briefs")?.body)
    }

    @Test fun cacheIsScopedPerServerAndSurvivesCorruption() {
        val store = FakeStore()
        val a = ResponseCache(store, "a") { 1 }
        val b = ResponseCache(store, "b") { 1 }
        a.put("me", "A")
        assertNull(b.get("me"))
        store.put("cache.a.me", "{not json")
        assertNull(a.get("me"))
    }

    @Test fun prefsDefaultsAndPersistence() {
        val store = FakeStore()
        val p = Prefs(store)
        assertEquals(LanguageChoice.System, p.language)
        assertEquals(ThemeChoice.System, p.theme)
        p.language = LanguageChoice.Hebrew; p.theme = ThemeChoice.Dark; p.serverUrl = "https://x"
        val q = Prefs(store)
        assertEquals(LanguageChoice.Hebrew, q.language)
        assertEquals(ThemeChoice.Dark, q.theme)
        assertEquals("https://x", q.serverUrl)
    }

    @Test fun languageResolutionAndDirection() {
        assertEquals("he", resolveLanguage(LanguageChoice.Hebrew, "en", "en"))
        assertEquals("en", resolveLanguage(LanguageChoice.English, "he", "he"))
        assertEquals("he", resolveLanguage(LanguageChoice.System, "he", "en"))   // account locale wins
        assertEquals("he", resolveLanguage(LanguageChoice.System, null, "iw"))   // else device
        assertEquals("en", resolveLanguage(LanguageChoice.System, null, "fr"))
        assertEquals(LayoutDirection.Rtl, directionFor("he"))
        assertEquals(LayoutDirection.Ltr, directionFor("en"))
    }
}
