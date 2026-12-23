package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.BaseFood
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.NutritionRepository
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.ui.modules.finance.RequestError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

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

    /** The shared food database, or empty while it loads (or when the server has none). */
    var baseFoods: List<BaseFood> by mutableStateOf(emptyList())
        private set
    private var baseFoodsLoading = false

    /** Loads the base foods once; it is the same for everyone and only changes when the seed runs. */
    fun loadBaseFoods() {
        if (baseFoods.isNotEmpty() || baseFoodsLoading) return
        baseFoodsLoading = true
        scope.launch {
            // An empty answer (old server, offline) is tried again the next time the sheet opens.
            try { baseFoods = repo.baseFoods() } finally { baseFoodsLoading = false }
        }
    }

    val today get() = data?.today

    /** Reads the day on screen again; "today" stays today, so the page moves on after midnight. */
    fun reload() = load(day?.takeIf { it != today })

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
    suspend fun mutate(block: suspend (shownDay: String) -> NutritionDay): RequestError? {
        val request = ++latest
        return try {
            val next = block(day ?: data?.day ?: "")
            if (request == latest) { data = next; day = next.day; offlineSinceMs = null }
            null
        } catch (e: CancellationException) {
            throw e
        } catch (_: UnauthorizedException) {
            RequestError.Failed
        } catch (_: ApiException) {
            RequestError.Failed
        } catch (_: Exception) {
            RequestError.Network
        } finally {
            if (request == latest) loading = false
        }
    }
}

@Composable
internal fun mealName(meal: String) = stringResource(
    when (meal) { "breakfast" -> Res.string.nutrition_meal_breakfast; "lunch" -> Res.string.nutrition_meal_lunch; "dinner" -> Res.string.nutrition_meal_dinner; else -> Res.string.nutrition_meal_snack },
)

@Composable
internal fun unitName(unit: String, label: String?) = when (unit) {
    "unit" -> label?.takeIf { it.isNotBlank() } ?: stringResource(Res.string.nutrition_unit_unit)
    "ml" -> stringResource(Res.string.nutrition_unit_ml)
    else -> stringResource(Res.string.nutrition_unit_g)
}

/** "150 g", "250 ml", "2 × slice". */
@Composable
internal fun amountText(amount: Double, unit: String, label: String?): String {
    val v = plainNumber(amount)
    return when {
        unit == "unit" && !label.isNullOrBlank() -> "$v × $label"
        unit == "unit" -> if (amount == 1.0) stringResource(Res.string.nutrition_units_count_one) else stringResource(Res.string.nutrition_units_count_many, v)
        unit == "ml" -> stringResource(Res.string.nutrition_amount_ml, v)
        else -> stringResource(Res.string.nutrition_amount_g, v)
    }
}

/** "per 100 g" / "per 100 ml" / the unit's name. */
@Composable
internal fun basisText(unit: String, label: String?) = when (unit) {
    "unit" -> unitName(unit, label)
    "ml" -> stringResource(Res.string.nutrition_per100_ml)
    else -> stringResource(Res.string.nutrition_per100_g)
}

@Composable
internal fun kcalText(v: Double) = stringResource(Res.string.nutrition_kcal, displayNumber(v))

@Composable
internal fun macroLine(p: Double, c: Double, f: Double) =
    stringResource(Res.string.nutrition_macro_line, displayNumber(p), displayNumber(c), displayNumber(f))

internal fun parseNum(s: String): Double? = s.trim().replace(',', '.').toDoubleOrNull()
