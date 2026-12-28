package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.data.repo.BaseFood
import io.github.liavnegev.nexus.data.repo.NutritionFood
import io.github.liavnegev.nexus.data.repo.Nutrients
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow

// Amount units, ported from packages/core/src/nutrition.ts, and the state behind the amount field.

/** What an amount can be typed in. Stored amounts stay g, ml or units. */
val WEIGHT_UNITS = listOf("mg", "g", "kg")
val UNIT_KINDS = listOf("unit", "slice", "serving")

private val GRAMS = mapOf("mg" to 0.001, "g" to 1.0, "kg" to 1000.0, "ml" to 1.0)

fun isCountUnit(unit: String): Boolean = unit in UNIT_KINDS

/** Drops floating point dust (0.1 + 0.2) without losing milligrams: ten significant digits. */
fun tidyAmount(value: Double): Double {
    if (value == 0.0 || !value.isFinite()) return value
    val digits = 9 - floor(log10(abs(value))).toInt()
    if (digits > 300) return value
    // Dividing by a whole power of ten gives the nearest double, multiplying by 0.1 would not.
    return if (digits >= 0) { val p = 10.0.pow(digits); floor(value * p + 0.5) / p }
    else { val p = 10.0.pow(-digits); floor(value / p + 0.5) * p }
}

/**
 * The same amount in another unit: 1.5 kg = 1500 g; with a weight per unit, 2 slices of 30 g = 60 g.
 * Null when it cannot be known (units without a weight); the typed number then stays as it is.
 */
fun convertAmount(value: Double, from: String, to: String, gramsPerUnit: Double? = null): Double? {
    if (from == to || (isCountUnit(from) && isCountUnit(to))) return value
    val perUnit = gramsPerUnit?.takeIf { it > 0 }
    val fromGrams = GRAMS[from] ?: perUnit ?: return null
    val toGrams = GRAMS[to] ?: perUnit ?: return null
    return tidyAmount(value * fromGrams / toGrams)
}

/** How an amount is stored: mg and kg as g, slices and servings as units. */
data class StoredAmount(val amount: Double, val unit: String, val unitKind: String?)

fun storedAmount(value: Double, unit: String): StoredAmount = when {
    isCountUnit(unit) -> StoredAmount(value, "unit", unit)
    unit == "ml" -> StoredAmount(value, "ml", null)
    else -> StoredAmount(convertAmount(value, unit, "g")!!, "g", null)
}

private fun Nutrients.times(f: Double) = Nutrients(calories * f, protein * f, carbs * f, fat * f)

/** Exact totals for [amount], not rounded. */
fun scaleExact(per: Nutrients, unit: String, amount: Double): Nutrients = per.times(amount / basisOf(unit))

/** Values per 100 g/ml or per unit, back from a logged (unrounded) total. */
fun perBasis(total: Nutrients, unit: String, amount: Double): Nutrients = if (amount <= 0) Nutrients() else total.times(basisOf(unit) / amount)

/**
 * A food's values for another way of counting it: per 100 g from per unit and back.
 * Null when the units differ and the food has no weight per unit.
 */
fun perInUnit(per: Nutrients, foodUnit: String, unitWeight: Double?, wanted: String): Nutrients? {
    if (foodUnit == wanted) return per
    if (unitWeight == null || unitWeight <= 0) return null
    // g and ml of the same food are not interchangeable without a density.
    if (foodUnit != "unit" && wanted != "unit") return null
    return if (wanted == "unit") scaleExact(per, foodUnit, unitWeight) else perBasis(per, wanted, unitWeight)
}

/** Digits of a barcode, or null when it cannot be one (EAN-8, UPC-A, EAN-13, GTIN-14). */
fun cleanBarcode(value: String): String? {
    val digits = value.filterNot { it.isWhitespace() || it == '-' }
    if (digits.length !in 8..14 || digits.any { it !in '0'..'9' }) return null
    // UPC-A is EAN-13 with a leading zero, which is how Open Food Facts stores it.
    return if (digits.length == 12) "0$digits" else digits
}

// --- Numbers ------------------------------------------------------------------------------

/**
 * A number without exponent or trailing zeros: at most [decimals] places, but below 1 as many as
 * [significant] digits need, so a small amount never turns into "0".
 */
internal fun decimal(v: Double, decimals: Int, significant: Int): String {
    if (!v.isFinite() || v == 0.0) return "0"
    val a = abs(v)
    val places = if (a >= 1) decimals else maxOf(decimals, significant - 1 - floor(log10(a)).toInt()).coerceAtMost(12)
    var scale = 1L
    repeat(places) { scale *= 10 }
    if (a * scale >= Long.MAX_VALUE / 2) return a.toLong().toString()
    val n = floor(a * scale + 0.5 + 1e-9).toLong()
    val fraction = (n % scale).toString().padStart(places, '0').trimEnd('0')
    return (if (v < 0 && n > 0) "-" else "") + (n / scale) + (if (places == 0 || fraction.isEmpty()) "" else ".$fraction")
}

/** A number put into a text field: precise enough to be typed back without changing the amount. */
fun inputNumber(v: Double, unit: String = "g"): String = if (unit == "kg") decimal(v, 6, 6) else decimal(v, 3, 4)

private val NUMBER = Regex("""\d*[.,]?\d*""")

/** A typed number, with a dot or a comma; null when it is not one ("NaN" and "1e5" are not). */
internal fun parseNum(s: String): Double? = s.trim().takeIf { NUMBER.matches(it) }?.replace(',', '.')?.toDoubleOrNull()

// --- The amount field ---------------------------------------------------------------------

/**
 * One choice of the unit selector. [grams] is what one of a count unit weighs (null = not known).
 * [label] names a count unit in the app's language; null = the unit's own name.
 */
data class UnitOption(val unit: String, val label: String? = null, val grams: Double? = null, val servingKey: String? = null) {
    val id get() = if (servingKey != null) "$unit:$servingKey" else unit
    val isCount get() = isCountUnit(unit)
}

val WEIGHT_OPTIONS = listOf(UnitOption("g"), UnitOption("mg"), UnitOption("kg"))
private val ML_OPTIONS = listOf(UnitOption("ml"))

/** The measures a food counted in [unit] takes: g, mg and kg, or ml. */
fun measureOptions(unit: String): List<UnitOption> = if (unit == "ml") ML_OPTIONS else WEIGHT_OPTIONS

/**
 * What an amount of a food can be given in. Its own unit first; the other way of counting only
 * when one unit has a known weight, since nothing could be computed without it.
 * [measure] is what a counted food is weighed in ("ml" for a drink).
 */
fun unitOptions(unit: String, kind: String?, label: String?, unitWeight: Double?, measure: String = "g"): List<UnitOption> {
    val weight = unitWeight?.takeIf { it > 0 }
    val count = UnitOption(kind ?: "unit", label?.takeIf { it.isNotBlank() }, weight)
    return when {
        unit != "unit" -> measureOptions(unit) + if (weight != null) listOf(count) else emptyList()
        weight != null -> listOf(count) + measureOptions(measure)
        else -> listOf(count)
    }
}

/** The name of a custom unit ("cup"); null for slices and servings, which the app names in its own language. */
fun customLabel(kind: String?, label: String?): String? = label?.takeIf { it.isNotBlank() && kind != "slice" && kind != "serving" }

fun foodOptions(f: NutritionFood): List<UnitOption> = unitOptions(f.unit, f.unitKind, customLabel(f.unitKind, f.unitLabel), f.unitWeight)

/** A base food's named servings, then weight. */
fun baseOptions(f: BaseFood, language: String): List<UnitOption> =
    f.servings.filter { it.grams > 0 }.map { UnitOption("unit", localized(it.labelHe, it.labelEn, language), it.grams, it.key) } + WEIGHT_OPTIONS

/**
 * What the amount field holds: the typed text and its unit. [exact] is the number behind a text the
 * app filled in, so going 100 g -> slices -> g comes back to 100 and not to 99.99.
 */
data class AmountInput(val text: String, val option: UnitOption, val exact: Double? = null) {
    /** The number when it can be logged, else null. */
    val value: Double? get() = (exact ?: parseNum(text))?.takeIf { it > 0 && storedAmount(it, option.unit).amount <= MAX_AMOUNT }
    val stored: StoredAmount? get() = value?.let { storedAmount(it, option.unit) }

    fun typed(next: String) = AmountInput(next, option)

    /** Another unit, with the number converted; it stays as typed when the weight is not known. */
    fun switchTo(next: UnitOption): AmountInput {
        val v = exact ?: parseNum(text) ?: return copy(option = next)
        val converted = convertAmount(v, option.unit, next.unit, if (option.isCount) option.grams else next.grams)
        return if (converted == null || converted == v) copy(option = next) else of(converted, next)
    }

    companion object {
        const val MAX_AMOUNT = 100_000.0
        fun of(value: Double, option: UnitOption) = AmountInput(inputNumber(value, option.unit), option, value)
    }
}

/** An amount stored as g, ml or units, shown in the matching option. */
fun inputFor(amount: Double, unit: String, options: List<UnitOption>, servingKey: String? = null): AmountInput {
    val option = options.firstOrNull { if (unit == "unit") it.isCount && (servingKey == null || it.servingKey == servingKey) else it.unit == unit }
        ?: options.first()
    // Under a gram is typed and read in milligrams.
    val mg = options.firstOrNull { it.unit == "mg" }
    if (option.unit == "g" && amount > 0 && amount < 1 && mg != null) return AmountInput.of(tidyAmount(amount * 1000), mg)
    return AmountInput.of(amount, option)
}

/** Quick amounts under the amount; [usual] is the food's own, when it is in this unit. */
fun amountPresets(option: UnitOption, usual: Double? = null): List<Double> {
    val base = when {
        option.isCount -> listOf(0.5, 1.0, 2.0)
        option.unit == "ml" -> listOf(100.0, 200.0, 330.0)
        option.unit == "kg" -> listOf(0.25, 0.5, 1.0)
        option.unit == "mg" -> listOf(100.0, 250.0, 500.0)
        else -> listOf(100.0, 150.0, 200.0)
    }
    return (listOfNotNull(usual?.takeIf { it > 0 }) + base).distinct().sorted()
}

/** What one tap on plus or minus can change an amount by. */
fun amountSteps(option: UnitOption): List<Double> = when {
    option.isCount -> listOf(0.25, 0.5, 1.0)
    option.unit == "kg" -> listOf(0.05, 0.1, 0.25, 0.5)
    option.unit == "mg" -> listOf(10.0, 50.0, 100.0, 500.0)
    else -> listOf(10.0, 25.0, 50.0, 100.0)
}

fun defaultStep(option: UnitOption): Double = when {
    option.isCount -> 1.0
    option.unit == "kg" -> 0.1
    option.unit == "mg" -> 50.0
    else -> 10.0
}

/** The amount after plus or minus; null when that would be nothing, less than nothing or too much. Empty counts as 0. */
fun AmountInput.stepped(by: Double): AmountInput? {
    val next = tidyAmount((exact ?: parseNum(text) ?: 0.0) + by)
    return if (next > 0) AmountInput.of(next, option).takeIf { it.value != null } else null
}

// --- The values of a food being typed -------------------------------------------------------

/**
 * One value as typed. A number the app filled in keeps its exact value behind the rounded text, so
 * what the person did not touch is sent as it was, also after switching the basis and back.
 */
internal class ValueField(start: Double?) {
    private data class Before(val unit: String, val weight: Double?, val value: Double)

    var text by mutableStateOf(start?.let { inputNumber(it) } ?: "")
        private set
    private var exact: Double? = start
    private var before: Before? = null

    /** Empty counts as 0; null when it is not a number. */
    val number: Double? get() = if (text.isBlank()) 0.0 else exact ?: parseNum(text)

    fun type(next: String) {
        if (next == text) return
        text = next
        exact = null
        before = null
    }

    fun convert(from: String, to: String, weight: Double?) {
        val value = number
        if (text.isBlank() || value == null) return
        val back = before?.takeIf { it.unit == to && it.weight == weight }?.value
        val next = back ?: perInUnit(Nutrients(value), from, weight, to)?.let { tidyAmount(it.calories) } ?: return
        before = Before(from, weight, value)
        exact = next
        text = inputNumber(next)
    }
}

/** The four values as typed. */
internal class ValuesState(per: Nutrients?) {
    val calories = ValueField(per?.calories)
    val protein = ValueField(per?.protein)
    val carbs = ValueField(per?.carbs)
    val fat = ValueField(per?.fat)
    private val all = listOf(calories, protein, carbs, fat)

    private fun numbers(): Nutrients? {
        if (calories.text.isBlank()) return null
        return Nutrients(calories.number ?: return null, protein.number ?: return null, carbs.number ?: return null, fat.number ?: return null)
    }

    /** Null until calories are filled in and every value is a plausible number; empty macros count as 0. */
    fun per(unit: String): Nutrients? = numbers()?.takeIf { plausiblePer(unit, it) }

    /** Numbers no food has, which the server refuses: worth a word, since saving stays off. */
    fun implausible(unit: String): Boolean = numbers()?.let { !plausiblePer(unit, it) } ?: false

    /** Whether going from [from] to [to] needs the weight of one unit: only when there is a number to convert. */
    fun needWeight(from: String, to: String): Boolean = (from == "unit") != (to == "unit") && all.any { (it.number ?: 0.0) > 0 }

    /** Per 100 g to per unit and back; 100 g and 100 ml keep the numbers. */
    fun convert(from: String, to: String, weight: Double?) = all.forEach { it.convert(from, to, weight) }
}

/** What a food's values are for: 100 g, 100 ml, or one unit with a name and a weight; and the values. */
internal class FoodValuesState(food: NutritionFood? = null) {
    /** g, ml or unit; changed by [switchTo]. */
    var unit by mutableStateOf(food?.unit ?: "g")
        private set
    /** unit, slice or serving; null = never chosen. */
    var kind by mutableStateOf(food?.unitKind)
    var label by mutableStateOf(customLabel(food?.unitKind, food?.unitLabel) ?: "")
    var weightInput by mutableStateOf(food?.unitWeight?.let { inputFor(it, measureOf(food.unit), measureOptions(measureOf(food.unit))) } ?: AmountInput("", UnitOption("g")))
    val values = ValuesState(food?.per)

    val counted get() = unit == "unit"
    val measure get() = measureOf(unit)
    /** The weight in what this food is measured in: "330 g" is read as "330 ml" for a drink. */
    val weight: AmountInput get() = measureOptions(measure).let { options -> if (options.any { it.id == weightInput.option.id }) weightInput else weightInput.switchTo(options.first()) }
    val unitWeight: Double? get() = unitWeightOf(weight)
    val per: Nutrients? get() = values.per(unit)
    val sentKind: String? get() = if (counted) kind ?: "unit" else kind
    /** A name of its own is kept by the server only for a food counted in units. */
    val sentLabel: String? get() = label.trim().takeIf { counted && it.isNotEmpty() && (kind == null || kind == "unit") }
    val options get() = unitOptions(unit, sentKind, sentLabel, unitWeight)

    fun needsWeight(to: String): Boolean = unitWeight == null && values.needWeight(unit, to)

    fun switchTo(to: String) {
        // The weight reads the same in g and ml, so the number stands for both.
        values.convert(unit, to, unitWeight)
        unit = to
    }

    private companion object { fun measureOf(unit: String) = if (unit == "ml") "ml" else "g" }
}

private const val MAX_UNIT_WEIGHT = 20_000.0

/** Empty is fine: the weight is optional. */
internal fun unitWeightOk(input: AmountInput): Boolean = input.text.isBlank() || unitWeightOf(input) != null
internal fun unitWeightOf(input: AmountInput): Double? = input.stored?.amount?.takeIf { it <= MAX_UNIT_WEIGHT }
