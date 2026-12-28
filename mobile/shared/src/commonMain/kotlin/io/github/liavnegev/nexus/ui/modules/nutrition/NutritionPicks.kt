package io.github.liavnegev.nexus.ui.modules.nutrition

import io.github.liavnegev.nexus.data.repo.BaseFood
import io.github.liavnegev.nexus.data.repo.FoodHit
import io.github.liavnegev.nexus.data.repo.MealItem
import io.github.liavnegev.nexus.data.repo.MealItemDraft
import io.github.liavnegev.nexus.data.repo.NewEntry
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.NutritionEntry
import io.github.liavnegev.nexus.data.repo.NutritionFood
import io.github.liavnegev.nexus.data.repo.RecentFood
import io.github.liavnegev.nexus.data.repo.SavedMeal
import io.github.liavnegev.nexus.data.repo.Serving

/**
 * Any food an amount can be given for: one of the user's own, one of the shared database, a saved
 * meal or recipe, an entry being changed, or only numbers (typed by hand, or a recent row whose food is gone). [per] is per 100 g/ml or per unit.
 */
internal data class FoodPick(
    val key: String,
    val name: String,
    val emoji: String?,
    val per: Nutrients,
    val unit: String,
    val options: List<UnitOption>,
    val start: AmountInput,
    val own: NutritionFood? = null,
    val base: BaseFood? = null,
    val meal: SavedMeal? = null,
    val foodId: String? = null,
    val builtinKey: String? = null,
    val unitWeight: Double? = null,
    /** The stored name of a custom unit, sent back as it is. */
    val unitLabel: String? = null,
    val unitKind: String? = null,
) {
    /** Only numbers: it can be saved to My foods while logging. */
    val isFree get() = base == null && meal == null && foodId == null && builtinKey == null

    /** Values per 100 g/ml or per unit for an amount stored in [wanted]; null when it cannot be computed. */
    fun perIn(wanted: String): Nutrients? = perInUnit(per, unit, unitWeight, wanted)

    /** Exact totals of [input]. */
    fun exactTotals(input: AmountInput): Nutrients? {
        val s = input.stored ?: return null
        base?.let { b -> return baseLog(b, input)?.let { scaleExact(it.per, it.unit, it.amount) } }
        if (meal != null && s.unit == "unit" && s.amount > MAX_PORTIONS) return null
        // An entry's other servings weigh something else than the unit its values are for.
        val grams = input.option.grams?.takeIf { input.option.isCount && it > 0 }
        if (unit == "unit" && s.unit == "unit" && grams != null && unitWeight != null && unitWeight > 0) return scaleExact(per, unit, s.amount * (grams / unitWeight))
        return perInUnit(per, unit, grams ?: unitWeight, s.unit)?.let { scaleExact(it, s.unit, s.amount) }
    }

    fun totals(input: AmountInput): Nutrients? = exactTotals(input)?.let { sumNutrients(listOf(it)) }
}

/** The server logs at most this many portions of a meal at once. */
private const val MAX_PORTIONS = 1000.0

/** What [input] weighs in grams (ml count as grams); null when one unit has no known weight. */
internal fun gramsOf(input: AmountInput): Double? =
    input.stored?.let { s -> if (s.unit == "unit") input.option.grams?.takeIf { it > 0 }?.let { it * s.amount } else s.amount }

private fun baseLog(base: BaseFood, input: AmountInput): BaseFoodLog? =
    input.stored?.let { baseFoodLog(base, modeOfUnit(it.unit), it.amount, input.option.servingKey) }

internal fun ownPick(f: NutritionFood, key: String = "m${f.id}", amount: Double = f.serving, unit: String = f.unit): FoodPick {
    val options = foodOptions(f)
    return FoodPick(
        key, f.name, f.emoji, f.per, f.unit, options, inputFor(amount, unit, options),
        own = f, foodId = f.id, unitWeight = f.unitWeight, unitLabel = f.unitLabel, unitKind = f.unitKind,
    )
}

/** Opens on one of its first serving, or 100 g when it has none. */
internal fun basePick(f: BaseFood, language: String, key: String = "s${f.id}"): FoodPick {
    val options = baseOptions(f, language)
    val first = options.first()
    return FoodPick(key, localized(f.nameHe, f.nameEn, language), f.emoji, f.per100, "g", options, AmountInput.of(if (first.isCount) 1.0 else 100.0, first), base = f)
}

internal fun hitPick(hit: FoodHit, language: String): FoodPick = when (hit) {
    is FoodHit.Mine -> ownPick(hit.food)
    is FoodHit.Base -> basePick(hit.food, language)
    is FoodHit.Meal -> mealPick(hit.meal)
}

/** A saved meal or recipe as one food: by portions, and by grams when it has a known weight. Opens on one portion. */
internal fun mealPick(m: SavedMeal, key: String = "meal${m.id}"): FoodPick {
    // An older server sends no values per 100 g and would take grams for a single portion.
    val weight = m.portionGrams?.takeIf { it > 0 && m.per100 != null }
    val options = unitOptions("unit", "serving", null, weight)
    val per = scaleExact(m.exactTotals ?: m.totals, "unit", 1 / (if (m.portions > 0) m.portions else 1.0))
    return FoodPick(key, m.name, m.emoji, per, "unit", options, AmountInput.of(1.0, options.first()), meal = m, unitWeight = weight, unitKind = "serving")
}

/** Every portion of a saved meal. */
internal val FoodPick.wholeMeal: AmountInput? get() = meal?.let { m -> options.firstOrNull { it.isCount }?.let { AmountInput.of(if (m.portions > 0) m.portions else 1.0, it) } }

/** Only numbers. */
internal fun freePick(
    key: String, name: String, emoji: String?, per: Nutrients, unit: String, amount: Double,
    unitKind: String? = null, unitLabel: String? = null, unitWeight: Double? = null, foodId: String? = null, builtinKey: String? = null, shownLabel: String? = unitLabel,
): FoodPick {
    val options = unitOptions(unit, unitKind, customLabel(unitKind, shownLabel), unitWeight)
    return FoodPick(
        key, name, emoji, per, unit, options, inputFor(amount, unit, options),
        foodId = foodId, builtinKey = builtinKey, unitWeight = unitWeight, unitLabel = unitLabel, unitKind = unitKind,
    )
}

/** Something eaten lately, opened on the way and amount used last time. */
internal fun recentPick(r: RecentFood, foods: List<NutritionFood>, language: String, key: String): FoodPick {
    r.base?.let { b ->
        val pick = basePick(b, language, key)
        val known = r.unit != "unit" || b.servings.any { it.key == r.servingKey }
        return if (known) pick.copy(start = inputFor(r.lastAmount, r.unit, pick.options, r.servingKey)) else pick
    }
    // A saved food shows its values of today, which the server logs with, as long as they fit the
    // unit used then. When they do not (33 g of what is now counted by scoops), the old ones stand.
    val own = r.foodId?.let { id -> foods.firstOrNull { it.id == id } }
    if (own != null && perInUnit(own.per, own.unit, own.unitWeight, r.unit) != null) return ownPick(own, key, r.lastAmount, r.unit)
    val builtin = r.builtinKey?.let { builtinFood(it) }?.takeIf { it.unit == r.unit }
    return freePick(
        key, localizedOr(r.name, r.names, language) ?: r.name, r.emoji, builtin?.per ?: Nutrients(r.calories, r.protein, r.carbs, r.fat), r.unit, r.lastAmount,
        unitKind = r.unitKind, unitLabel = r.unitLabel, foodId = r.foodId, builtinKey = if (r.foodId == null) r.builtinKey else null,
        shownLabel = builtin?.unitLabel(language) ?: localizedOr(r.unitLabel, r.unitLabels, language),
    )
}

/** The entry to log, or null when the amount is not one. The server takes a known food's values from the food itself. */
internal fun FoodPick.entry(input: AmountInput, day: String, meal: String, saveFood: Boolean = false): NewEntry? {
    val s = input.stored ?: return null
    if (base != null) {
        val log = baseLog(base, input) ?: return null
        return NewEntry(
            day, meal, name, base.emoji, log.amount, log.unit, if (log.serving != null) input.option.label else null, log.per, null, null, false,
            mode = log.mode, baseFoodId = base.id, servingKey = log.serving?.key,
        )
    }
    val save = saveFood && isFree
    // A food being saved keeps the unit its values are for ("2 slices", not "60 g").
    val stored = if (save && s.unit != unit) StoredAmount(convertAmount(s.amount, s.unit, unit, unitWeight) ?: return null, unit, unitKind) else s
    val per = perIn(stored.unit) ?: return null
    return NewEntry(
        day, meal, name, emoji, stored.amount, stored.unit, if (stored.unit == "unit") unitLabel else null, per, foodId, if (foodId != null) null else builtinKey, save,
        unitKind = if (stored.unit == "unit" && foodId == null && builtinKey == null) unitKind else null,
        unitWeight = if (save) unitWeight else null,
    )
}

/**
 * This food as an item of a saved meal; [saved] = it is in the meal on the server already. The
 * server takes no unit weight for a typed item, so a new one with a known weight goes in grams.
 */
internal fun FoodPick.mealItem(input: AmountInput, saved: Boolean = false): MealItemDraft? {
    val grams = if (saved || base != null || own != null) null else gramsOf(input)
    val s = if (grams != null && input.option.isCount) StoredAmount(grams, "g", null) else input.stored ?: return null
    val count = s.unit == "unit"
    if (base != null) return MealItemDraft(name, base.emoji, s.amount, s.unit, if (count) input.option.label else null, null, baseFoodId = base.id, servingKey = if (count) input.option.servingKey else null)
    val per = perIn(s.unit) ?: return null
    // A saved food's old values (see recentPick) do not go with its id: then the numbers alone are kept.
    val id = own?.id
    return MealItemDraft(name, emoji, s.amount, s.unit, if (count) unitLabel else null, if (count) unitKind else null, foodId = id, per = if (id == null) per else null)
}

/** A saved meal's item opened for editing. A base food is rebuilt from the item until the real one is asked for. */
internal fun itemPick(i: MealItem, foods: List<NutritionFood>, language: String, key: String): Pair<FoodPick, AmountInput> {
    val per = perBasis(Nutrients(i.calories, i.protein, i.carbs, i.fat), i.unit, i.amount)
    val name = localizedOr(i.name, i.names, language) ?: i.name
    if (i.baseFoodId != null) {
        val grams = i.servingGrams
        if (i.unit != "unit" || (grams != null && grams > 0 && i.servingKey != null)) {
            val serving = if (i.unit == "unit") Serving(i.servingKey!!, i.unitLabels?.he ?: i.unitLabel ?: "", i.unitLabels?.en ?: "", grams!!) else null
            val food = BaseFood(
                i.baseFoodId, nameHe = i.names?.he ?: i.name, nameEn = i.names?.en ?: "", emoji = i.emoji,
                per100 = if (serving != null) perBasis(per, "g", serving.grams) else per, servings = listOfNotNull(serving),
            )
            val pick = basePick(food, language, key)
            return pick to inputFor(i.amount, i.unit, pick.options, i.servingKey)
        }
    }
    val own = i.foodId?.let { id -> foods.firstOrNull { it.id == id } }
    val pick = if (own != null && perInUnit(own.per, own.unit, own.unitWeight, i.unit) != null) ownPick(own, key, i.amount, i.unit)
    else freePick(key, name, i.emoji, per, i.unit, i.amount, unitKind = i.unitKind, unitLabel = i.unitLabel, unitWeight = i.servingGrams)
    return pick to pick.start
}

// --- Editing an entry -----------------------------------------------------------------------

/** What an entry's amount can be changed to. [base] adds a base food's servings once it is loaded. */
internal fun entryOptions(e: NutritionEntry, own: NutritionFood?, base: BaseFood?, language: String): List<UnitOption> {
    if (e.baseFoodId != null) {
        if (base != null && (e.unit != "unit" || base.servings.any { it.key == e.servingKey && it.grams > 0 })) return baseOptions(base, language)
        val label = localizedOr(e.unitLabel, e.unitLabels, language)
        val serving = if (e.unit == "unit") listOf(UnitOption("unit", label, e.servingGrams?.takeIf { it > 0 }, e.servingKey)) else emptyList()
        return serving + if (e.unit != "unit" || (e.servingGrams ?: 0.0) > 0) WEIGHT_OPTIONS else emptyList()
    }
    val kind = if (e.unit == "unit") e.unitKind else if (e.savedMealId != null) "serving" else own?.unitKind
    val label = if (e.unit == "unit") localizedOr(e.unitLabel, e.unitLabels, language) else own?.unitLabel
    return unitOptions(e.unit, kind, customLabel(kind, label), e.servingGrams, measure = if (own?.unit == "ml") "ml" else "g")
}

/** A logged entry as a food whose amount can be changed: its own values, scaled as the server will. */
internal fun entryPick(e: NutritionEntry, own: NutritionFood?, base: BaseFood?, language: String): FoodPick {
    val options = entryOptions(e, own, base, language)
    return FoodPick(
        "e${e.id}", localizedOr(e.name, e.names, language) ?: e.name, e.emoji, perBasis(Nutrients(e.calories, e.protein, e.carbs, e.fat), e.unit, e.amount), e.unit,
        options, inputFor(e.amount, e.unit, options, e.servingKey), unitWeight = e.servingGrams, unitKind = e.unitKind,
    )
}

/** What to send for an edited entry; everything null = the amount stays exactly as it was. */
internal data class EntryChange(val amount: Double? = null, val unit: String? = null, val servingKey: String? = null)

internal fun entryChange(e: NutritionEntry, input: AmountInput): EntryChange? {
    val s = input.stored ?: return null
    val key = if (e.baseFoodId != null && s.unit == "unit") input.option.servingKey else null
    val recounted = s.unit != e.unit || (key != null && key != e.servingKey)
    if (!recounted && s.amount == e.amount) return EntryChange()
    return if (recounted) EntryChange(s.amount, s.unit, key) else EntryChange(s.amount)
}

// --- Lists ----------------------------------------------------------------------------------

/** One spelling for filtering: apostrophes vanish instead of splitting a word, doubled yod and vav count once. */
fun foldForSearch(value: String): String =
    normalizeFoodName(value.filterNot { it in "'\"`´‘’“”׳״" }).replace(Regex("י{2,}"), "י").replace(Regex("ו{2,}"), "ו")

/** Whether every word of [query] is somewhere in [texts], in any order. */
fun matchesFilter(query: String, texts: List<String?>): Boolean {
    val words = foldForSearch(query).split(" ").filter { it.isNotEmpty() }
    if (words.isEmpty()) return true
    val text = texts.filterNotNull().joinToString(" ") { foldForSearch(it) }
    return words.all { it in text }
}

internal fun FoodPick.filterTexts(): List<String?> =
    listOf(name, own?.altName, own?.barcode, base?.nameHe, base?.nameEn, base?.brand, base?.barcode) +
        meal?.items.orEmpty().flatMap { listOf(it.name, it.names?.he, it.names?.en) }

internal fun favoritePicks(data: NutritionDay, language: String, meals: List<SavedMeal> = emptyList()): List<FoodPick> =
    data.foods.filter { it.favorite }.map { ownPick(it, "fm${it.id}") } + data.favorites.map { basePick(it, language, "fs${it.id}") } +
        meals.filter { it.favorite }.map { mealPick(it, "fr${it.id}") }

/** What was eaten lately, newest first; a saved meal that still exists opens as that meal. */
internal fun recentPicks(data: NutritionDay, meals: List<SavedMeal>, language: String): List<FoodPick> = data.recent.mapIndexed { i, r ->
    val meal = r.savedMealId?.let { id -> meals.firstOrNull { it.id == id } } ?: return@mapIndexed recentPick(r, data.foods, language, "r$i")
    val pick = mealPick(meal, "r$i")
    // Logged by weight, and the weight is not known any more: one portion.
    if (pick.options.any { if (r.unit == "unit") it.isCount else it.unit == r.unit }) pick.copy(start = inputFor(r.lastAmount, r.unit, pick.options)) else pick
}

/** Whether Open Food Facts' attribution must be on screen. */
internal fun List<FoodPick>.anyOff(): Boolean = any { it.base?.source == "off" }
