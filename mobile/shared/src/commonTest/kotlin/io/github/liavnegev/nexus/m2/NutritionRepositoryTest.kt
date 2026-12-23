package io.github.liavnegev.nexus.m2

import io.github.liavnegev.nexus.FakeStore
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.data.ResponseCache
import io.github.liavnegev.nexus.data.repo.Goals
import io.github.liavnegev.nexus.data.repo.NewEntry
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.NutritionFood
import io.github.liavnegev.nexus.data.repo.NutritionRepository
import io.github.liavnegev.nexus.data.repo.RecentFood
import io.github.liavnegev.nexus.ui.modules.nutrition.buildCandidates
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.toByteArray
import io.ktor.http.HttpHeaders
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals

/** The exact JSON the server's zod schemas get (apps/web/src/lib/nutrition-api.ts). */
class NutritionRepositoryTest {
    private val bodies = mutableListOf<String>()
    private val repo = NutritionRepository(
        Repository("http://192.0.2.10:3180", ResponseCache(FakeStore(), "s") { 1L }, {}, { "tok" }, MockEngine { req ->
            bodies += String(req.body.toByteArray())
            respond("""{"day":"2026-12-23","today":"2026-12-23"}""", headers = headersOf(HttpHeaders.ContentType, "application/json"))
        }),
        null,
    )

    @Test fun clearedAndZeroGoalsAreSentAsNull() = runTest {
        repo.setGoals(Goals(2000.0, null, 0.0, 60.0), "2026-12-23")
        assertEquals("""{"calories":2000,"protein":null,"carbs":null,"fat":60}""", bodies.single())
    }

    /** Logged as 33 g, then the saved food became "1 scoop": the recent row keeps its unit and must send its own values. */
    @Test fun recentFoodWhoseSavedUnitChangedSendsTheValuesItShows() = runTest {
        val day = NutritionDay(
            "2026-12-23", "2026-12-23",
            foods = listOf(NutritionFood("f1", "Scoop", unit = "unit", unitLabel = "scoop", serving = 1.0, calories = 127.0, protein = 26.0, carbs = 1.8, fat = 1.9)),
            recent = listOf(RecentFood("Scoop", unit = "g", foodId = "f1", lastAmount = 33.0, calories = 386.0, protein = 79.0, carbs = 5.4, fat = 5.7)),
        )
        val found = buildCandidates(day, emptyList(), "en", "scoop").filter { it.foodId == "f1" }
        assertEquals(listOf("recent" to "g", "mine" to "unit"), found.map { it.source to it.unit })
        val c = found.first()
        assertEquals(Nutrients(386.0, 79.0, 5.4, 5.7), c.per)
        repo.addEntry(NewEntry(day.day, "breakfast", c.name, c.emoji, c.serving, c.unit, c.unitLabel, c.per, c.foodId, c.builtinKey, false), day.day)
        // Nullable fields go as null; `mode` may not be null on the server, so it is left out.
        assertEquals(
            """{"day":"2026-12-23","meal":"breakfast","name":"Scoop","emoji":null,"amount":33.0,"unit":"g","unitLabel":null,"per":{"calories":386.0,"protein":79.0,"carbs":5.4,"fat":5.7},"foodId":"f1","builtinKey":null,"saveFood":false}""",
            bodies.single(),
        )
    }
}
