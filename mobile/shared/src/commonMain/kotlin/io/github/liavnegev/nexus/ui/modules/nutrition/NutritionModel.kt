package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.NutritionRepository
import io.github.liavnegev.nexus.data.repo.SavedMeal
import io.github.liavnegev.nexus.resources.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import org.jetbrains.compose.resources.stringResource

/** Why a change was not made, as far as the person can do something about it. */
enum class NutritionError {
    Network, Failed,
    /** A final weight that is less than the food in the recipe. */
    ImplausibleWeight,
}

/**
 * The day on screen. `day` moves at once when the person steps through days; `data` is the last
 * answer. Every change answers with a day, and only the newest request may change the screen
 * (as the web's useNutrition).
 */
class NutritionModel(val repo: NutritionRepository, private val scope: CoroutineScope, val readOnly: Boolean) {
    var data: NutritionDay? by mutableStateOf(null)
        private set
    var day: String? by mutableStateOf(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set
    var offlineSinceMs: Long? by mutableStateOf(null)
        private set
    private var latest = 0

    /** Saved meals; null until the first answer. */
    var meals: List<SavedMeal>? by mutableStateOf(null)
        private set
    var mealsFailed by mutableStateOf(false)
        private set
    private var latestMeals = 0

    fun loadMeals() {
        val request = ++latestMeals
        scope.launch {
            try {
                val l = repo.meals()
                if (request == latestMeals) { meals = l.value.meals; mealsFailed = false }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (request == latestMeals) mealsFailed = meals == null
            }
        }
    }

    /** Runs a change of the saved meals, which answers with all of them. Null on success. */
    suspend fun mutateMeals(block: suspend () -> List<SavedMeal>): NutritionError? {
        val request = ++latestMeals
        return attempt {
            val next = block()
            if (request == latestMeals) { meals = next; mealsFailed = false }
        }
    }

    val today get() = data?.today

    /** Reads the day on screen again; "today" stays today, so the page moves on after midnight. */
    fun reload() {
        load(day?.takeIf { it != today })
        loadMeals()
    }

    fun load(target: String? = null) {
        val request = ++latest
        if (target != null) day = target
        loading = true
        scope.launch {
            try {
                val l = repo.day(target)
                if (request == latest) { data = l.value; day = l.value.day; offlineSinceMs = l.offlineSinceMs; failed = false }
            } catch (e: CancellationException) {
                throw e
            } catch (_: UnauthorizedException) {
            } catch (_: Exception) {
                // Back to the day whose numbers are on screen, so a change is never logged to a day not shown.
                if (request == latest) { day = data?.day; failed = data == null }
            } finally {
                if (request == latest) loading = false
            }
        }
    }

    /** Runs a change and shows the day it answers with. Null on success. */
    suspend fun mutate(block: suspend (shownDay: String) -> NutritionDay): NutritionError? {
        val request = ++latest
        return try {
            attempt {
                val next = block(day ?: data?.day ?: "")
                if (request == latest) { data = next; day = next.day; offlineSinceMs = null }
            }
        } finally {
            if (request == latest) loading = false
        }
    }

    internal fun isStarred(pick: FoodPick): Boolean = when {
        pick.meal != null -> meals?.firstOrNull { it.id == pick.meal.id }?.favorite == true
        pick.own != null -> data?.foods?.firstOrNull { it.id == pick.own.id }?.favorite == true
        pick.base != null -> data?.favorites?.any { it.id == pick.base.id } == true
        else -> false
    }

    /** Stars or unstars a saved meal, a food of the user or one of the shared database. */
    internal suspend fun star(pick: FoodPick, on: Boolean): NutritionError? =
        if (pick.meal != null) mutateMeals { repo.setMealFavorite(pick.meal.id, on) }
        else mutate { shown -> if (pick.own != null) repo.setFoodFavorite(pick.own.id, on, shown) else repo.setBaseFavorite(pick.base!!.id, on, shown) }

    /** Logs [input] of any food or saved meal to [slot] of the day on screen. */
    internal suspend fun log(pick: FoodPick, input: AmountInput, slot: String, saveFood: Boolean = false): NutritionError? = mutate { shown ->
        if (pick.meal != null) input.stored!!.let { repo.logMeal(pick.meal.id, shown, slot, it.amount, it.unit) }
        else repo.addEntry(pick.entry(input, shown, slot, saveFood)!!, shown)
    }

    private suspend fun attempt(block: suspend () -> Unit): NutritionError? = try {
        block()
        null
    } catch (e: CancellationException) {
        throw e
    } catch (_: UnauthorizedException) {
        NutritionError.Failed
    } catch (e: ApiException) {
        if (e.code == "implausible_weight") NutritionError.ImplausibleWeight else NutritionError.Failed
    } catch (_: Exception) {
        NutritionError.Network
    }
}

@Composable
internal fun mealName(meal: String) = stringResource(
    when (meal) { "breakfast" -> Res.string.nutrition_meal_breakfast; "lunch" -> Res.string.nutrition_meal_lunch; "dinner" -> Res.string.nutrition_meal_dinner; else -> Res.string.nutrition_meal_snack },
)

/** The name of what one unit is: a slice or serving in the app's language, else its own name, else null. */
@Composable
internal fun kindLabel(kind: String?, label: String?): String? = when (kind) {
    "slice" -> stringResource(Res.string.nutrition_kind_slice)
    "serving" -> stringResource(Res.string.nutrition_kind_serving)
    else -> label?.takeIf { it.isNotBlank() }
}

/** The name of a unit in the selector: "mg", "g", "slice", "cup". */
@Composable
internal fun optionName(o: UnitOption): String = o.label ?: stringResource(
    when (o.unit) {
        "mg" -> Res.string.nutrition_short_mg
        "g" -> Res.string.nutrition_short_g
        "kg" -> Res.string.nutrition_short_kg
        "ml" -> Res.string.nutrition_unit_ml
        "slice" -> Res.string.nutrition_kind_slice
        "serving" -> Res.string.nutrition_kind_serving
        else -> Res.string.nutrition_kind_unit
    },
)

/** "150 g", "250 mg", "250 ml", "2 × slice". Under a gram it is in milligrams, never "0 g". */
@Composable
internal fun amountText(amount: Double, unit: String, label: String?): String {
    val v = plainNumber(amount)
    return when {
        unit == "unit" && !label.isNullOrBlank() -> "$v × $label"
        unit == "unit" -> if (amount == 1.0) stringResource(Res.string.nutrition_units_count_one) else stringResource(Res.string.nutrition_units_count_many, v)
        unit == "ml" -> stringResource(Res.string.nutrition_amount_ml, v)
        amount > 0 && amount < 1 -> stringResource(Res.string.nutrition_amount_mg, plainNumber(tidyAmount(amount * 1000)))
        else -> stringResource(Res.string.nutrition_amount_g, v)
    }
}

/** An amount as typed: "1.5 kg", "2 × slice". */
@Composable
internal fun optionAmountText(value: Double, o: UnitOption): String = when {
    o.isCount -> amountText(value, "unit", o.label ?: kindLabel(o.unit, null))
    else -> plainNumber(value) + " " + optionName(o)
}

/** "per 100 g" / "per 100 ml" / "per slice" / the unit's name. */
@Composable
internal fun basisText(unit: String, label: String?, kind: String? = null) = when (unit) {
    "unit" -> stringResource(Res.string.nutrition_per_named, kindLabel(kind, label) ?: stringResource(Res.string.nutrition_kind_unit))
    "ml" -> stringResource(Res.string.nutrition_per100_ml)
    else -> stringResource(Res.string.nutrition_per100_g)
}

/** The meal closest to now. */
internal fun mealNow(): String = mealForHour(kotlin.time.Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault()).hour)

@Composable
internal fun kcalText(v: Double) = stringResource(Res.string.nutrition_kcal, displayNumber(v))
