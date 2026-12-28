package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.infrastructure.wrap
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.NexusJson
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
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

// The nutrition endpoints are `x-contract: loose`, so there is no generated client. These models
// mirror packages/core/src/nutrition-store.ts, nutrition-search.ts and nutrition-meals.ts.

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
    /** What one unit was (unit | slice | serving), shown in the app's language. */
    val unitKind: String? = null,
    val savedMealId: String? = null,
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
    // The full database (ADR-027); older servers send none of these, so all have defaults.
    /** "moh" = Ministry of Health, "off" = Open Food Facts (its attribution must be shown). */
    val source: String = "moh",
    val brand: String? = null,
    val barcode: String? = null,
    /** Which names were translated by us rather than given by the source. */
    val autoTranslated: AutoTranslated = AutoTranslated(),
    /** A macro is missing in the source and counted as 0. */
    val incomplete: Boolean = false,
)

@Serializable
data class AutoTranslated(val he: Boolean = false, val en: Boolean = false)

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
    /** The name in the other language (optional). */
    val altName: String? = null,
    val barcode: String? = null,
    /** What one unit is called; null = a plain unit, named by [unitLabel]. */
    val unitKind: String? = null,
    /** Grams (or ml) in one unit, optional. */
    val unitWeight: Double? = null,
) {
    val per get() = Nutrients(calories, protein, carbs, fat)
}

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
    val unitKind: String? = null,
    val savedMealId: String? = null,
    /** The whole base food it came from, so it can be logged again without another request. */
    val base: BaseFood? = null,
)

/** One food of a saved meal, with its totals for [amount]. */
@Serializable
data class MealItem(
    val id: String = "",
    val foodId: String? = null,
    val baseFoodId: String? = null,
    val name: String,
    val names: Bilingual? = null,
    val emoji: String? = null,
    val amount: Double,
    val unit: String,
    val unitLabel: String? = null,
    val unitLabels: Bilingual? = null,
    val unitKind: String? = null,
    val servingKey: String? = null,
    val servingGrams: Double? = null,
    val calories: Double = 0.0,
    val protein: Double = 0.0,
    val carbs: Double = 0.0,
    val fat: Double = 0.0,
)

/** A saved meal or recipe: several foods logged as one, by portions or by weight. */
@Serializable
data class SavedMeal(
    val id: String,
    val name: String,
    val emoji: String? = null,
    val portions: Double = 1.0,
    val favorite: Boolean = false,
    val items: List<MealItem> = emptyList(),
    val totals: Nutrients = Nutrients(),
    val perPortion: Nutrients = Nutrients(),
    val portionGrams: Double? = null,
    // Recipes and meals as one food (ADR-029); older servers send none of these, so all have defaults.
    /** "meal" or "recipe". */
    val kind: String = "meal",
    val instructions: String? = null,
    /** The cooked weight as typed; null = not given. */
    val finalWeight: Double? = null,
    val slot: String? = null,
    /** Weight of everything; null when it is not known. */
    val totalGrams: Double? = null,
    /** Per 100 g, not rounded; null when the weight is not known, and then grams cannot be logged. */
    val per100: Nutrients? = null,
    /** [totals] before rounding. */
    val exactTotals: Nutrients? = null,
    val weightEstimated: Boolean = false,
    val itemsWithoutWeight: Int = 0,
) {
    val isRecipe get() = kind == "recipe"
}

@Serializable
data class MealsResponse(val id: String? = null, val meals: List<SavedMeal> = emptyList())

/** A found food: one of the user's own, one of the shared database, or a saved meal or recipe. */
sealed interface FoodHit {
    data class Mine(val food: NutritionFood) : FoodHit
    data class Base(val food: BaseFood) : FoodHit
    data class Meal(val meal: SavedMeal) : FoodHit
}

data class FoodPage(val items: List<FoodHit>, val total: Int, val nextOffset: Int?)

@Serializable
private data class HitJson(val kind: String = "", val food: JsonObject? = null) {
    /** Null for a kind this version does not know. */
    fun toHit(): FoodHit? = food?.let {
        when (kind) {
            "mine" -> FoodHit.Mine(NexusJson.decodeFromJsonElement(NutritionFood.serializer(), it))
            "base" -> FoodHit.Base(NexusJson.decodeFromJsonElement(BaseFood.serializer(), it))
            "meal" -> FoodHit.Meal(NexusJson.decodeFromJsonElement(SavedMeal.serializer(), it))
            else -> null
        }
    }
}

@Serializable
private data class SearchJson(val items: List<HitJson> = emptyList(), val total: Int = 0, val offset: Int = 0, val nextOffset: Int? = null)

@Serializable
data class BarcodeDraft(val name: String? = null, val brand: String? = null)

@Serializable
private data class BarcodeJson(val barcode: String, val hit: HitJson? = null, val draft: BarcodeDraft? = null, val lookupFailed: Boolean = false)

/** What a scanned barcode is. No [hit]: start a new food with the barcode and [draft]; [lookupFailed] = Open Food Facts could not be asked. */
data class BarcodeResult(val barcode: String, val hit: FoodHit?, val draft: BarcodeDraft?, val lookupFailed: Boolean)

@Serializable
data class NutritionDay(
    val day: String,
    val today: String,
    val entries: List<NutritionEntry> = emptyList(),
    val totals: Nutrients = Nutrients(),
    val goals: Goals? = null,
    val foods: List<NutritionFood> = emptyList(),
    val recent: List<RecentFood> = emptyList(),
    /** Starred foods of the shared database (own foods carry `favorite` themselves). */
    val favorites: List<BaseFood> = emptyList(),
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
    /** What one unit is, for typed foods; a saved food brings its own. */
    val unitKind: String? = null,
    /** With [saveFood]: kept on the new food. */
    val unitWeight: Double? = null,
)

data class FoodDraft(
    val name: String,
    val emoji: String?,
    val unit: String,
    val unitLabel: String?,
    val serving: Double,
    val per: Nutrients,
    val favorite: Boolean,
    val altName: String? = null,
    val barcode: String? = null,
    val unitKind: String? = null,
    val unitWeight: Double? = null,
)

/** One item of a saved meal as sent; [per] only when no food gives the values. */
data class MealItemDraft(
    val name: String,
    val emoji: String?,
    val amount: Double,
    val unit: String,
    val unitLabel: String? = null,
    val unitKind: String? = null,
    val foodId: String? = null,
    val baseFoodId: String? = null,
    val servingKey: String? = null,
    val per: Nutrients? = null,
)

data class MealDraft(
    val name: String,
    val emoji: String?,
    val portions: Double,
    val favorite: Boolean,
    val items: List<MealItemDraft>,
    val kind: String = "meal",
    /** Null = left as it is on the server. */
    val slot: String? = null,
    /** Recipes only: null clears them. */
    val instructions: String? = null,
    val finalWeight: Double? = null,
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
     * One page of foods matching every word of [query], in Hebrew or English; [withMeals] also finds
     * saved meals and recipes. Never cached: the database stays on the server.
     */
    suspend fun search(query: String, offset: Int = 0, limit: Int = SEARCH_PAGE, withMeals: Boolean = false): FoodPage {
        val page: SearchJson = repo.call {
            repo.client.get(repo.base + "/nutrition/search") {
                instanceId?.let { parameter("instance", it) }
                parameter("q", query.take(100))
                parameter("offset", offset)
                parameter("limit", limit)
                if (withMeals) parameter("include", "meals")
            }.wrap()
        }
        return FoodPage(page.items.mapNotNull { it.toHit() }, page.total, page.nextOffset)
    }

    /** The food behind a barcode (digits only, see cleanBarcode). */
    suspend fun barcode(code: String): BarcodeResult {
        val r: BarcodeJson = repo.call {
            repo.client.get(repo.base + "/nutrition/barcode/$code") { instanceId?.let { parameter("instance", it) } }.wrap()
        }
        return BarcodeResult(r.barcode, r.hit?.toHit(), r.draft, r.lookupFailed)
    }

    suspend fun baseFood(id: String): BaseFood = repo.call {
        repo.client.get(repo.base + "/nutrition/base-foods/$id") { instanceId?.let { parameter("instance", it) } }.wrap()
    }

    suspend fun meals(): Loaded<MealsResponse> =
        repo.cached("nutrition.meals.$inst", MealsResponse.serializer()) {
            repo.client.get(repo.base + "/nutrition/meals") { instanceId?.let { parameter("instance", it) } }.wrap()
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
        e.unitKind?.let { put("unitKind", it) }
        e.unitWeight?.let { put("unitWeight", it) }
    })

    /**
     * Changes an entry. [amount] null keeps it exactly as stored. [unit] (and [servingKey] for a
     * base food) counts it another way; sent only when it changes, which older servers do not know.
     */
    suspend fun updateEntry(id: String, amount: Double?, meal: String, shownDay: String, unit: String? = null, servingKey: String? = null): NutritionDay =
        write("PATCH", "/entries/$id", shownDay, buildJsonObject {
            amount?.let { put("amount", it) }
            put("meal", meal)
            unit?.let { put("unit", it) }
            servingKey?.let { put("servingKey", it) }
        })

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

    /** A copy under [name], to change freely. */
    suspend fun duplicateFood(id: String, name: String, shownDay: String): NutritionDay =
        write("POST", "/foods/$id/duplicate", shownDay, buildJsonObject { put("name", name.take(NAME_MAX)) })

    /** Stars one of the user's own foods, changing nothing else. */
    suspend fun setFoodFavorite(id: String, on: Boolean, shownDay: String): NutritionDay =
        write("PATCH", "/foods/$id", shownDay, buildJsonObject { put("favorite", on) })

    /** Stars a food of the shared database. */
    suspend fun setBaseFavorite(id: String, on: Boolean, shownDay: String): NutritionDay =
        write(if (on) "PUT" else "DELETE", "/favorites/$id", shownDay, null)

    /** Logs [amount] of a saved meal as one entry, in portions or, when [unit] is "g", in grams; answers with that day. */
    suspend fun logMeal(id: String, day: String, meal: String, amount: Double, unit: String = "unit"): NutritionDay =
        write("POST", "/meals/$id/log", day, buildJsonObject { put("day", day); put("meal", meal); put(if (unit == "g") "grams" else "portions", amount) })

    /** Creates a saved meal, or replaces [id]. Answers with all of them. */
    suspend fun saveMeal(id: String?, m: MealDraft): List<SavedMeal> =
        writeMeals(if (id == null) "POST" else "PUT", if (id == null) "/meals" else "/meals/$id", mealJson(m))

    suspend fun setMealFavorite(id: String, on: Boolean): List<SavedMeal> = writeMeals("PATCH", "/meals/$id", buildJsonObject { put("favorite", on) })
    suspend fun deleteMeal(id: String): List<SavedMeal> = writeMeals("DELETE", "/meals/$id", null)
    suspend fun duplicateMeal(id: String, name: String): List<SavedMeal> =
        writeMeals("POST", "/meals/$id/duplicate", buildJsonObject { put("name", name.take(NAME_MAX)) })

    private fun mealJson(m: MealDraft) = buildJsonObject {
        put("name", m.name)
        put("emoji", m.emoji)
        put("portions", m.portions)
        put("favorite", m.favorite)
        put("kind", m.kind)
        m.slot?.let { put("slot", it) }
        if (m.kind == "recipe") {
            put("instructions", m.instructions)
            put("finalWeight", m.finalWeight)
        }
        putJsonArray("items") {
            m.items.forEach { i ->
                addJsonObject {
                    put("name", i.name)
                    put("emoji", i.emoji)
                    put("amount", i.amount)
                    put("unit", i.unit)
                    put("unitLabel", i.unitLabel)
                    put("unitKind", i.unitKind)
                    put("foodId", i.foodId)
                    put("baseFoodId", i.baseFoodId)
                    put("servingKey", i.servingKey)
                    i.per?.let { put("per", nutrientsJson(it)) }
                }
            }
        }
    }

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
        put("altName", f.altName)
        put("barcode", f.barcode)
        put("unitKind", f.unitKind)
        put("unitWeight", f.unitWeight)
    }

    private suspend fun write(method: String, path: String, shownDay: String, body: JsonObject?): NutritionDay =
        repo.call { send(method, path, shownDay, body).wrap() }

    private suspend fun writeMeals(method: String, path: String, body: JsonObject?): List<SavedMeal> {
        val r: MealsResponse = repo.call { send(method, path, null, body).wrap() }
        return r.meals
    }

    private suspend fun send(method: String, path: String, shownDay: String?, body: JsonObject?): io.ktor.client.statement.HttpResponse {
        val url = repo.base + "/nutrition" + path
        val config: io.ktor.client.request.HttpRequestBuilder.() -> Unit = {
            instanceId?.let { parameter("instance", it) }
            shownDay?.let { parameter("day", it) }
            if (body != null) { contentType(ContentType.Application.Json); setBody(body) }
        }
        return when (method) {
            "POST" -> repo.client.post(url, config)
            "PATCH" -> repo.client.patch(url, config)
            "PUT" -> repo.client.put(url, config)
            else -> repo.client.delete(url, config)
        }
    }

    companion object {
        const val SEARCH_PAGE = 30
        const val NAME_MAX = 200
    }
}
