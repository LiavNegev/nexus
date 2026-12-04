package io.github.liavnegev.nexus

import androidx.compose.ui.unit.LayoutDirection
import io.github.liavnegev.nexus.ui.directionFor
import io.github.liavnegev.nexus.ui.humanize
import kotlin.test.Test
import kotlin.test.assertEquals

class HelpersTest {
    @Test fun hebrewIsRtl() {
        assertEquals(LayoutDirection.Rtl, directionFor("he"))
        assertEquals(LayoutDirection.Ltr, directionFor("en"))
    }

    @Test fun humanizesKeys() {
        assertEquals("Open tasks", humanize("openTasks"))
        assertEquals("Total balance", humanize("total_balance"))
    }
}
