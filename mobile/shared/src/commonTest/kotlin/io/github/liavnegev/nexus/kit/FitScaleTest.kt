package io.github.liavnegev.nexus.ui.kit

import kotlin.test.Test
import kotlin.test.assertEquals

class FitScaleTest {
    @Test fun labelsShrinkTogetherOnlyWhenTheWidestDoesNotFit() {
        assertEquals(1f, fitScale(listOf(40, 60, 80), 80))
        assertEquals(0.5f, fitScale(listOf(40, 160), 80))
        assertEquals(1f, fitScale(emptyList(), 80))
        assertEquals(0f, fitScale(listOf(10), -5))
    }
}
