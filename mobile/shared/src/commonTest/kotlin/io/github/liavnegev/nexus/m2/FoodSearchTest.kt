@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package io.github.liavnegev.nexus.m2

import io.github.liavnegev.nexus.data.repo.BaseFood
import io.github.liavnegev.nexus.data.repo.FoodHit
import io.github.liavnegev.nexus.data.repo.FoodPage
import io.github.liavnegev.nexus.ui.modules.nutrition.FoodSearch
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class FoodSearchTest {
    private val asked = mutableListOf<Pair<String, Int>>()
    private var broken = false

    /** 70 foods for any query, 30 to a page, 100 ms each. */
    private suspend fun page(q: String, offset: Int): FoodPage {
        asked += q to offset
        delay(100)
        if (broken) throw IllegalStateException("no network")
        val end = minOf(offset + 30, 70)
        return FoodPage((offset until end).map { FoodHit.Base(BaseFood("$q$it")) }, 70, end.takeIf { it < 70 })
    }

    private fun ids(s: FoodSearch) = s.items.map { (it as FoodHit.Base).food.id }

    @Test fun waitsForTypingToStopAndDropsTheRequestBefore() = runTest {
        val s = FoodSearch(this, ::page)
        s.type("m"); advanceTimeBy(100); s.type("mi"); advanceTimeBy(100); s.type("milk")
        assertTrue(s.loading)
        advanceTimeBy(251); runCurrent()
        assertEquals(listOf("milk" to 0), asked)
        // A new query while the answer is on its way: the old answer never shows.
        s.type("rice")
        advanceUntilIdle()
        assertEquals(listOf("milk" to 0, "rice" to 0), asked)
        assertEquals("rice0", ids(s).first())
        assertFalse(s.loading)
        // A space at the end is the same query.
        s.type("rice "); advanceUntilIdle()
        assertEquals(2, asked.size)
    }

    @Test fun loadsPagesOnceEachUntilTheEnd() = runTest {
        val s = FoodSearch(this, ::page)
        s.type("milk"); advanceUntilIdle()
        s.more(); s.more(); advanceUntilIdle()
        s.more(); advanceUntilIdle()
        s.more(); advanceUntilIdle()
        assertEquals(listOf(0, 30, 60), asked.map { it.second })
        assertEquals(70, ids(s).toSet().size)
        assertEquals(70, s.total)
    }

    @Test fun failureCanBeRetriedAndClearingStops() = runTest {
        val s = FoodSearch(this, ::page)
        broken = true
        s.type("milk"); advanceUntilIdle()
        assertTrue(s.failed && s.items.isEmpty() && !s.loading)
        broken = false
        s.retry(); advanceUntilIdle()
        assertEquals(30, s.items.size)
        // A failed next page keeps what is on screen and does not ask again by itself.
        broken = true
        s.more(); advanceUntilIdle(); s.more(); advanceUntilIdle()
        assertTrue(s.failed && s.items.size == 30)
        assertEquals(3, asked.size)
        broken = false
        s.retry(); advanceUntilIdle()
        assertEquals(60, s.items.size)
        s.type("rice"); s.type(""); advanceUntilIdle()
        assertTrue(s.items.isEmpty() && !s.loading && !s.failed)
        assertEquals(4, asked.size)
    }
}
