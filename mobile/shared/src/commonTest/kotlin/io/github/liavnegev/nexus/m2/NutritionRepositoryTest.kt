package io.github.liavnegev.nexus.m2

import io.github.liavnegev.nexus.FakeStore
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.data.ResponseCache
import io.github.liavnegev.nexus.data.repo.*
import io.github.liavnegev.nexus.ui.modules.nutrition.entry
import io.github.liavnegev.nexus.ui.modules.nutrition.ownPick
import io.github.liavnegev.nexus.ui.modules.nutrition.recentPick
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
    private val calls = mutableListOf<String>()
    private var answer = """{"day":"2026-12-23","today":"2026-12-23"}"""
    private val repo = NutritionRepository(
        Repository("http://192.0.2.10:3180", ResponseCache(FakeStore(), "s") { 1L }, {}, { "tok" }, MockEngine { req ->
            bodies += String(req.body.toByteArray())
            calls += req.method.value + " " + req.url.encodedPathAndQuery.removePrefix("/api/v1/nutrition")
            respond(answer, headers = headersOf(HttpHeaders.ContentType, "application/json"))
        }),
        null,
    )
    private val today = "2026-12-23"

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
        val c = recentPick(day.recent[0], day.foods, "en", "r0")
        assertEquals(Nutrients(386.0, 79.0, 5.4, 5.7), c.per)
        repo.addEntry(c.entry(c.start, day.day, "breakfast")!!, day.day)
        // Nullable fields go as null; `mode` may not be null on the server, so it is left out.
        assertEquals(
            """{"day":"2026-12-23","meal":"breakfast","name":"Scoop","emoji":null,"amount":33.0,"unit":"g","unitLabel":null,"per":{"calories":386.0,"protein":79.0,"carbs":5.4,"fat":5.7},"foodId":"f1","builtinKey":null,"saveFood":false}""",
            bodies.single(),
        )
    }

    @Test fun searchSendsTheQueryAndReadsBothKindsOfFood() = runTest {
        answer = """{"items":[{"kind":"mine","food":{"id":"f1","name":"קוטג' שלי","unit":"g","serving":125,"favorite":true,"calories":95,"protein":11,"carbs":1.5,"fat":5,"altName":"My cottage","barcode":null,"unitKind":null,"unitWeight":250}},
            {"kind":"base","food":{"id":"b1","slug":"off-7290004131074","category":"dairy","nameHe":"קוטג'","nameEn":"Cottage","emoji":null,"per100":{"calories":95,"protein":11,"carbs":1.5,"fat":5},"servings":[{"key":"serving","labelHe":"מנה","labelEn":"serving","grams":125}],"sourceUrl":"https://example.org","source":"off","brand":"Tnuva","barcode":"7290004131074","autoTranslated":{"he":false,"en":true},"incomplete":true}},
            {"kind":"later","food":{"id":"x"}}],"total":41,"offset":30,"nextOffset":33}"""
        val page = repo.search("קוטג' 5%", 30)
        assertEquals("GET /search?q=%D7%A7%D7%95%D7%98%D7%92%27+5%25&offset=30&limit=30", calls.single())
        assertEquals(41 to 33, page.total to page.nextOffset)
        assertEquals(2, page.items.size) // a kind from a newer server is left out
        assertEquals(250.0, (page.items[0] as FoodHit.Mine).food.unitWeight)
        val base = (page.items[1] as FoodHit.Base).food
        assertEquals(listOf<Any?>("off", "Tnuva", true, true), listOf(base.source, base.brand, base.autoTranslated.en, base.incomplete))
    }

    @Test fun barcodeAnswers() = runTest {
        answer = """{"barcode":"7290004131074","hit":null,"draft":{"name":"Bamba","brand":null},"lookupFailed":false}"""
        assertEquals(BarcodeResult("7290004131074", null, BarcodeDraft("Bamba"), false), repo.barcode("7290004131074"))
        assertEquals("GET /barcode/7290004131074", calls.single())
        answer = """{"barcode":"7290004131074","hit":{"kind":"base","food":{"id":"b1"}},"draft":null,"lookupFailed":false}"""
        assertEquals("b1", (repo.barcode("7290004131074").hit as FoodHit.Base).food.id)
    }

    @Test fun foodFormFieldsAndStars() = runTest {
        repo.createFood(FoodDraft("Toast", null, "unit", null, 2.0, Nutrients(75.0), false, altName = "טוסט", barcode = "7290004131074", unitKind = "slice"), today)
        assertEquals("""{"name":"Toast","emoji":null,"unit":"unit","unitLabel":null,"serving":2.0,"calories":75.0,"protein":0.0,"carbs":0.0,"fat":0.0,"favorite":false,"altName":"טוסט","barcode":"7290004131074","unitKind":"slice","unitWeight":null}""", bodies.last())
        repo.setFoodFavorite("f1", true, today)
        assertEquals("""{"favorite":true}""", bodies.last())
        repo.duplicateFood("f1", "Toast (copy)", today)
        repo.setBaseFavorite("b1", true, today)
        repo.setBaseFavorite("b1", false, today)
        assertEquals(
            listOf("POST /foods?day=$today", "PATCH /foods/f1?day=$today", "POST /foods/f1/duplicate?day=$today", "PUT /favorites/b1?day=$today", "DELETE /favorites/b1?day=$today"),
            calls,
        )
    }

    @Test fun entryEditSendsTheUnitOnlyWhenItChanges() = runTest {
        repo.updateEntry("e1", null, "lunch", today)
        repo.updateEntry("e1", 3.0, "lunch", today)
        repo.updateEntry("e1", 2.0, "lunch", today, "unit", "thick")
        assertEquals(listOf("""{"meal":"lunch"}""", """{"amount":3.0,"meal":"lunch"}""", """{"amount":2.0,"meal":"lunch","unit":"unit","servingKey":"thick"}"""), bodies)
    }

    @Test fun savedMeals() = runTest {
        repo.logMeal("sm1", today, "dinner", 1.0)
        assertEquals("""{"day":"2026-12-23","meal":"dinner","portions":1.0}""", bodies.last())
        answer = """{"id":"sm1","meals":[{"id":"sm1","name":"Toast","portions":2,"favorite":true,"items":[{"id":"i1","name":"Bread","amount":2,"unit":"unit","calories":150}],"totals":{"calories":150},"perPortion":{"calories":75},"portionGrams":30}]}"""
        val meals = repo.saveMeal(null, MealDraft("Toast", null, 2.0, true, listOf(MealItemDraft("Bread", null, 2.0, "unit", baseFoodId = "b1", servingKey = "slice"), MealItemDraft("Jam", null, 10.0, "g", per = Nutrients(250.0)))))
        assertEquals(75.0, meals.single().perPortion.calories)
        assertEquals(
            """{"name":"Toast","emoji":null,"portions":2.0,"favorite":true,"kind":"meal","items":[{"name":"Bread","emoji":null,"amount":2.0,"unit":"unit","unitLabel":null,"unitKind":null,"foodId":null,"baseFoodId":"b1","servingKey":"slice"},{"name":"Jam","emoji":null,"amount":10.0,"unit":"g","unitLabel":null,"unitKind":null,"foodId":null,"baseFoodId":null,"servingKey":null,"per":{"calories":250.0,"protein":0.0,"carbs":0.0,"fat":0.0}}]}""",
            bodies.last(),
        )
        repo.saveMeal("sm1", MealDraft("Toast", null, 1.0, false, emptyList()))
        repo.setMealFavorite("sm1", false)
        repo.duplicateMeal("sm1", "Toast (copy)")
        repo.deleteMeal("sm1")
        assertEquals("sm1", repo.meals().value.meals.single().id)
        assertEquals(listOf("POST /meals/sm1/log?day=$today", "POST /meals", "PUT /meals/sm1", "PATCH /meals/sm1", "POST /meals/sm1/duplicate", "DELETE /meals/sm1", "GET /meals"), calls)
    }

    @Test fun recipesAreFoundSavedAndLoggedByGrams() = runTest {
        answer = """{"items":[{"kind":"meal","food":{"id":"sm1","name":"Soup","emoji":null,"portions":4,"favorite":false,"items":[],"totals":{"calories":1099},"perPortion":{"calories":275},"portionGrams":300,"kind":"recipe","instructions":"Cook.","finalWeight":1200,"slot":null,"totalGrams":1200,"per100":{"calories":91.6,"protein":6.3,"carbs":15.6,"fat":0.25},"exactTotals":{"calories":1099.2,"protein":76,"carbs":187,"fat":3},"weightEstimated":false,"itemsWithoutWeight":1}}],"total":1,"offset":0,"nextOffset":null}"""
        val soup = (repo.search("soup", withMeals = true).items.single() as FoodHit.Meal).meal
        assertEquals("GET /search?q=soup&offset=0&limit=30&include=meals", calls.single())
        assertEquals(listOf<Any?>(true, "Cook.", 1200.0, 91.6, 1099.2, 1), listOf(soup.isRecipe, soup.instructions, soup.finalWeight, soup.per100!!.calories, soup.exactTotals!!.calories, soup.itemsWithoutWeight))
        answer = """{"day":"2026-12-23","today":"2026-12-23"}"""
        repo.logMeal("sm1", today, "lunch", 150.0, "g")
        assertEquals("""{"day":"2026-12-23","meal":"lunch","grams":150.0}""", bodies.last())
        answer = """{"meals":[]}"""
        // Cleared fields of a recipe go as null; a meal does not mention them, and sends its time of day.
        repo.saveMeal("sm1", MealDraft("Soup", null, 4.0, false, emptyList(), kind = "recipe"))
        assertEquals("""{"name":"Soup","emoji":null,"portions":4.0,"favorite":false,"kind":"recipe","instructions":null,"finalWeight":null,"items":[]}""", bodies.last())
        repo.saveMeal(null, MealDraft("Lunch", null, 1.0, false, emptyList(), slot = "lunch"))
        assertEquals("""{"name":"Lunch","emoji":null,"portions":1.0,"favorite":false,"kind":"meal","slot":"lunch","items":[]}""", bodies.last())
    }

    /** What a server (or a copy saved on the phone) from before the full database answers. */
    @Test fun anOlderServersDayStillReads() = runTest {
        answer = """{"day":"2026-12-23","today":"2026-12-23","entries":[{"id":"e1","day":"2026-12-23","meal":"lunch","eatenAt":"2026-12-23T10:00:00Z","foodId":null,"builtinKey":null,"name":"Egg","emoji":null,"amount":2,"unit":"unit","unitLabel":"egg","calories":144,"protein":12,"carbs":1,"fat":9}],
            "totals":{"calories":144,"protein":12,"carbs":1,"fat":9},"goals":null,"foods":[{"id":"f1","name":"Bar","emoji":null,"unit":"unit","unitLabel":"bar","serving":1,"favorite":false,"calories":200,"protein":10,"carbs":20,"fat":8}],
            "recent":[{"name":"Egg","emoji":null,"unit":"unit","unitLabel":"egg","foodId":null,"builtinKey":"egg","lastAmount":2,"count":3,"calories":72,"protein":6,"carbs":0.5,"fat":4.5}]}"""
        val d = repo.day(null).value
        assertEquals(emptyList(), d.favorites)
        assertEquals("bar", ownPick(d.foods[0]).options.single().label)
        assertEquals(144.0, recentPick(d.recent[0], d.foods, "he", "r0").let { it.totals(it.start) }!!.calories)
    }
}
