package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.infrastructure.wrap
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.request.patch
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.contentType
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// The nutrition endpoints are `x-contract: loose`, so there is no generated client. These models
// mirror packages/core/src/nutrition-store.ts.

@Serializable
data class Nutrients(val calories: Double = 0.0, val protein: Double = 0.0, val carbs: Double = 0.0, val fat: Double = 0.0)

@Serializable
data class Goals(val calories: Double? = null, val protein: Double? = null, val carbs: Double? = null, val fat: Double? = null)

@Serializable
data class NutritionEntry(
    val id: String,
    val day: String,
    val meal: String,
    val foodId: String? = null,
    val builtinKey: String? = null,
    val name: String,
    val emoji: String? = null,
    val amount: Double,
    val unit: String,
    val unitLabel: String? = null,
    val calories: Double = 0.0,
    val protein: Double = 0.0,
    val carbs: Double = 0.0,
    val fat: Double = 0.0,
    // Serving or weight logging; older servers send none of these, so all have defaults.
    val logMode: String? = null,
    val baseFoodId: String? = null,
    val servingKey: String? = null,
    val servingGrams: Double? = null,
    /** For base foods: name and serving label in both languages, so they follow the app's language. */
    val names: Bilingual? = null,
    val unitLabels: Bilingual? = null,
)

@Serializable
data class Bilingual(val he: String = "", val en: String = "")

/** A named serving of a base food and what it weighs. */
@Serializable
data class Serving(val key: String, val labelHe: String = "", val labelEn: String = "", val grams: Double = 0.0)

/** A food of the shared database, values per 100 g (mirrors BaseFoodView). */
@Serializable
data class BaseFood(
    val id: String,
    val slug: String = "",
    val category: String = "",
    val nameHe: String = "",
    val nameEn: String = "",
    val emoji: String? = null,
    val per100: Nutrients = Nutrients(),
    val servings: List<Serving> = emptyList(),
    val sourceUrl: String = "",
)

@Serializable
data class BaseFoodsResponse(val foods: List<BaseFood> = emptyList())

@Serializable
data class NutritionFood(
    val id: String,
    val name: String,
    val emoji: String? = null,
    val unit: String,
    val unitLabel: String? = null,
    val serving: Double = 100.0,
    val favorite: Boolean = false,
    val calories: Double = 0.0,
    val protein: Double = 0.0,
    val carbs: Double = 0.0,
    val fat: Double = 0.0,
)

@Serializable
data class RecentFood(
    val name: String,
    val emoji: String? = null,
    val unit: String,
    val unitLabel: String? = null,
    val foodId: String? = null,
    val builtinKey: String? = null,
    val lastAmount: Double = 1.0,
    val count: Int = 1,
    val calories: Double = 0.0,
    val protein: Double = 0.0,
    val carbs: Double = 0.0,
    val fat: Double = 0.0,
    val baseFoodId: String? = null,
    val logMode: String? = null,
    val servingKey: String? = null,
    val names: Bilingual? = null,
    val unitLabels: Bilingual? = null,
)

@Serializable
data class NutritionDay(
    val day: String,
    val today: String,
    val entries: List<NutritionEntry> = emptyList(),
    val totals: Nutrients = Nutrients(),
    val goals: Goals? = null,
    val foods: List<NutritionFood> = emptyList(),
    val recent: List<RecentFood> = emptyList(),
)

@Serializable
data class DayTotal(
    val day: String,
    val entries: Int = 0,
    val calories: Double = 0.0,
    val protein: Double = 0.0,
    val carbs: Double = 0.0,
    val fat: Double = 0.0,
)

@Serializable data class Split(val protein: Int = 0, val carbs: Int = 0, val fat: Int = 0)
@Serializable data class TopFood(val name: String, val emoji: String? = null, val count: Int = 0, val calories: Double = 0.0)
@Serializable data class MealCalories(val breakfast: Double = 0.0, val lunch: Double = 0.0, val dinner: Double = 0.0, val snack: Double = 0.0)

@Serializable
data class NutritionReport(
    val days: List<DayTotal> = emptyList(),
    val loggedDays: Int = 0,
    val average: Nutrients? = null,
    val split: Split? = null,
    val averagedDays: Int = 0,
    val onGoalDays: Int? = null,
    val streak: Int = 0,
    val goals: Goals? = null,
    val topFoods: List<TopFood> = emptyList(),
    val meals: MealCalories = MealCalories(),
)

/** What the add-entry form sends (the server validates and, for saved/built-in foods, re-reads the values). */
data class NewEntry(
    val day: String,
    val meal: String,
    val name: String,
    val emoji: String?,
    val amount: Double,
    val unit: String,
    val unitLabel: String?,
    val per: Nutrients,
    val foodId: String?,
    val builtinKey: String?,
    val saveFood: Boolean,
    /** "serving" or "weight"; for a base food the server takes its values, not [per]. */
    val mode: String? = null,
    val baseFoodId: String? = null,
    val servingKey: String? = null,
)

data class FoodDraft(
    val name: String,
    val emoji: String?,
    val unit: String,
    val unitLabel: String?,
    val serving: Double,
    val per: Nutrients,
    val favorite: Boolean,
)

/** Nutrition reads (cached for offline) and writes. Every change answers with the day on screen. */
class NutritionRepository(private val repo: Repository, private val instanceId: String?) {
    private val inst get() = instanceId ?: "own"

    /** [day] null = today as the server sees it. */
    suspend fun day(day: String?): Loaded<NutritionDay> =
        repo.cached("nutrition.day.$inst.${day ?: "today"}", NutritionDay.serializer()) {
            repo.client.get(repo.base + "/nutrition") {
                instanceId?.let { parameter("instance", it) }
                day?.let { parameter("day", it) }
            }.wrap()
        }

    suspend fun report(days: Int): Loaded<NutritionReport> =
        repo.cached("nutrition.stats.$inst.$days", NutritionReport.serializer()) {
            repo.client.get(repo.base + "/nutrition/stats") {
                instanceId?.let { parameter("instance", it) }
                parameter("days", days)
            }.wrap()
        }

    /**
     * The shared food database. A server from before base foods (404) or any failure without a
     * cached copy gives an empty list, so the add sheet still offers recent, saved and built-in foods.
     */
    suspend fun baseFoods(): List<BaseFood> = try {
        repo.cached("nutrition.baseFoods", BaseFoodsResponse.serializer()) {
            repo.client.get(repo.base + "/nutrition/base-foods") {
                instanceId?.let { parameter("instance", it) }
            }.wrap()
        }.value.foods
    } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    suspend fun addEntry(e: NewEntry, shownDay: String): NutritionDay = write("POST", "/entries", shownDay, buildJsonObject {
        put("day", e.day)
        put("meal", e.meal)
        put("name", e.name)
        put("emoji", e.emoji)
        put("amount", e.amount)
        put("unit", e.unit)
        put("unitLabel", e.unitLabel)
        put("per", nutrientsJson(e.per))
        put("foodId", e.foodId)
        put("builtinKey", e.builtinKey)
        put("saveFood", e.saveFood)
        // Only when set: the server's `mode` may be left out but not null.
        e.mode?.let { put("mode", it) }
        e.baseFoodId?.let { put("baseFoodId", it) }
        e.servingKey?.let { put("servingKey", it) }
    })

    suspend fun updateEntry(id: String, amount: Double, meal: String, shownDay: String): NutritionDay =
        write("PATCH", "/entries/$id", shownDay, buildJsonObject { put("amount", amount); put("meal", meal) })

    suspend fun deleteEntry(id: String, shownDay: String): NutritionDay = write("DELETE", "/entries/$id", shownDay, null)

    /** A null goal clears it, and so does 0: the form shows both as empty and the server takes 1 and up. */
    suspend fun setGoals(g: Goals, shownDay: String): NutritionDay = write("PUT", "/goals", shownDay, buildJsonObject {
        fun goal(v: Double?) = v?.toLong()?.takeIf { it > 0 }?.let { JsonPrimitive(it) } ?: JsonNull
        put("calories", goal(g.calories))
        put("protein", goal(g.protein))
        put("carbs", goal(g.carbs))
        put("fat", goal(g.fat))
    })

    suspend fun createFood(f: FoodDraft, shownDay: String): NutritionDay = write("POST", "/foods", shownDay, foodJson(f))
    suspend fun updateFood(id: String, f: FoodDraft, shownDay: String): NutritionDay = write("PATCH", "/foods/$id", shownDay, foodJson(f))
    suspend fun deleteFood(id: String, shownDay: String): NutritionDay = write("DELETE", "/foods/$id", shownDay, null)

    private fun nutrientsJson(n: Nutrients) = buildJsonObject {
        put("calories", n.calories); put("protein", n.protein); put("carbs", n.carbs); put("fat", n.fat)
    }

    private fun foodJson(f: FoodDraft) = buildJsonObject {
        put("name", f.name)
        put("emoji", f.emoji)
        put("unit", f.unit)
        put("unitLabel", f.unitLabel)
        put("serving", f.serving)
        put("calories", f.per.calories); put("protein", f.per.protein); put("carbs", f.per.carbs); put("fat", f.per.fat)
        put("favorite", f.favorite)
    }

    private suspend fun write(method: String, path: String, shownDay: String, body: JsonObject?): NutritionDay = repo.call {
        val url = repo.base + "/nutrition" + path
        val config: io.ktor.client.request.HttpRequestBuilder.() -> Unit = {
            instanceId?.let { parameter("instance", it) }
            parameter("day", shownDay)
            if (body != null) { contentType(ContentType.Application.Json); setBody(body) }
        }
        when (method) {
            "POST" -> repo.client.post(url, config)
            "PATCH" -> repo.client.patch(url, config)
            "PUT" -> repo.client.put(url, config)
            else -> repo.client.delete(url, config)
        }.wrap()
    }
}
