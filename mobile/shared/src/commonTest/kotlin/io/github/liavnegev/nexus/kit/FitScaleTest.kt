package io.github.liavnegev.nexus.ui.kit

import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import kotlin.test.Test
import kotlin.test.assertEquals

class FitScaleTest {
    @Test fun labelsShrinkTogetherOnlyWhenTheWidestDoesNotFit() {
        assertEquals(1f, fitScale(listOf(40, 60, 80), 80))
        assertEquals(0.5f, fitScale(listOf(40, 160), 80))
        assertEquals(1f, fitScale(emptyList(), 80))
        assertEquals(0f, fitScale(listOf(10), -5))
    }

    @Test fun shrinkingWorksWithoutALetterSpacing() {
        val s = TextStyle(fontSize = 14.sp).scaled(0.5f)
        assertEquals(7.sp, s.fontSize)
        assertEquals(TextUnit.Unspecified, s.letterSpacing)
        assertEquals(1.sp, TextStyle(fontSize = 14.sp, letterSpacing = 2.sp).scaled(0.5f).letterSpacing)
    }
}
