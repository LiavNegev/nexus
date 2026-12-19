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
        p.language = LanguageChoice.Hebrew; p.theme = ThemeChoice.Dark; p.servers = listOf("https://x", "http://192.168.1.2")
        val q = Prefs(store)
        assertEquals(LanguageChoice.Hebrew, q.language)
        assertEquals(ThemeChoice.Dark, q.theme)
        assertEquals(listOf("https://x", "http://192.168.1.2"), q.servers)
    }

    @Test fun oldSingleServerPrefMovesIntoTheListAndKeepsTheCacheKey() {
        val store = FakeStore()
        store.put("server_url", "http://192.168.1.100:3080")
        val p = Prefs(store)
        assertEquals(listOf("http://192.168.1.100:3080"), p.servers)
        assertNull(store.get("server_url"))
        // Same key the old code used for the cache scope, so the cache survives the update.
        assertEquals("http19216811003080", p.serverKey)
        p.servers = p.servers + "http://100.64.0.5:3080"
        assertEquals(2, Prefs(store).servers.size)
        assertEquals(p.serverKey, Prefs(store).serverKey)
        p.servers = emptyList()
        assertEquals(emptyList(), Prefs(store).servers)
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
