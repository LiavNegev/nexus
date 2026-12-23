package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.data.isolateCode
import kotlin.test.Test
import kotlin.test.assertEquals

class BidiTest {
    private fun marked(s: String) = isolateCode(s).replace('\u2066', '<').replace('\u2069', '>').replace("\u2060", "")

    @Test fun pathsAndAddressesBecomeLtrIslandsWithoutTheSentencePunctuation() {
        assertEquals("התיקייה היא </srv/data/media/music>.", marked("התיקייה היא /srv/data/media/music."))
        assertEquals("פתחו את <http://192.168.1.10:8123>, ואז", marked("פתחו את http://192.168.1.10:8123, ואז"))
        assertEquals("השרת ב-<192.168.1.10:3080>.", marked("השרת ב-192.168.1.10:3080."))
    }

    @Test fun ordinaryTextIsLeftAlone() {
        for (s in listOf("סרטים/סדרות", "חימום / קירור", "גרסה 0.2.131", "יחס 1/2", "מתחבר ל-Jellyfin.", "and/or", "סרטים/tv", "")) assertEquals(s, marked(s))
    }
}
