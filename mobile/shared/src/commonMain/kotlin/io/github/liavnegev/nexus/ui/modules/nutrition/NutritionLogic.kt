package io.github.liavnegev.nexus.ui.modules.nutrition

import io.github.liavnegev.nexus.data.repo.BaseFood
import io.github.liavnegev.nexus.data.repo.Bilingual
import io.github.liavnegev.nexus.data.repo.DayTotal
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.data.repo.Serving
import kotlin.math.floor
import kotlin.math.roundToInt

// Pure nutrition helpers, ported from packages/core/src/nutrition.ts and nutrition-foods.ts.

val MEALS = listOf("breakfast", "lunch", "dinner", "snack")
val FOOD_UNITS = listOf("g", "ml", "unit")

/** Grams and ml are counted per 100; units per one. */
fun basisOf(unit: String): Double = if (unit == "unit") 1.0 else 100.0

private fun round1(v: Double) = floor(v * 10 + 0.5) / 10

/** Totals for [amount] of a food whose values are per 100 g/ml or per unit, rounded for display. */
fun scaleNutrients(per: Nutrients, unit: String, amount: Double): Nutrients {
    val f = amount / basisOf(unit)
    return Nutrients(floor(per.calories * f + 0.5), round1(per.protein * f), round1(per.carbs * f), round1(per.fat * f))
}

fun sumNutrients(items: List<Nutrients>): Nutrients = Nutrients(
    floor(items.sumOf { it.calories } + 0.5),
    round1(items.sumOf { it.protein }),
    round1(items.sumOf { it.carbs }),
    round1(items.sumOf { it.fat }),
)

data class MacroSplit(val protein: Int, val carbs: Int, val fat: Int)

/** Share of the calories from protein, carbs and fat (4, 4 and 9 kcal per gram), in whole percent. */
fun macroSplit(protein: Double, carbs: Double, fat: Double): MacroSplit? {
    val p = protein * 4
    val c = carbs * 4
    val f = fat * 9
    val total = p + c + f
    if (total <= 0) return null
    val pp = (p / total * 100).let { floor(it + 0.5).toInt() }
    val cc = (c / total * 100).let { floor(it + 0.5).toInt() }
    return MacroSplit(pp, cc, maxOf(0, 100 - pp - cc))
}

/** Calories a macro-only goal adds up to (protein 4, carbs 4, fat 9 kcal per gram). */
fun caloriesFromMacros(protein: Double, carbs: Double, fat: Double): Int = (protein * 4 + carbs * 4 + fat * 9).roundToInt()

/** Folds case, Hebrew points and punctuation so "קוטג'" finds "קוטג" and "Cottage" finds "cottage". */
fun normalizeFoodName(value: String): String {
    val sb = StringBuilder()
    var lastSpace = true
    for (ch in value.replace('־', ' ')) {
        val code = ch.code
        // Hebrew points and cantillation marks (U+0591..U+05C7) and combining marks (U+0300..U+036F) vanish.
        if (code in 0x0591..0x05C7 || code in 0x0300..0x036F) continue
        if (ch.isLetterOrDigit()) { sb.append(ch.lowercaseChar()); lastSpace = false }
        else if (!lastSpace) { sb.append(' '); lastSpace = true }
    }
    return sb.toString().trim()
}

// --- Saved meals and recipes (packages/core/src/nutrition.ts) ---------------------------

/** One ingredient: its exact totals, and its weight when known. */
data class MealPart(val totals: Nutrients, val grams: Double?)

/** A meal or recipe seen as one food. Nothing here is rounded. */
data class MealFacts(
    val totals: Nutrients,
    val perPortion: Nutrients,
    /** Null when the weight is not known. */
    val per100: Nutrients?,
    /** The final weight when given, else the ingredients' sum; null when some ingredient has no weight. */
    val totalGrams: Double?,
    val portionGrams: Double?,
    /** No final weight was given: the weight is the sum of the ingredients. */
    val weightFromParts: Boolean,
    val partsWithoutWeight: Int,
) {
    /** A given weight that is less than the food in it: a typing mistake (80 for 800), which the server refuses too. */
    val implausibleWeight get() = !weightFromParts && per100 != null && !plausiblePer("g", per100)
}

fun mealFacts(parts: List<MealPart>, portions: Double, finalWeight: Double? = null): MealFacts {
    val totals = Nutrients(parts.sumOf { it.totals.calories }, parts.sumOf { it.totals.protein }, parts.sumOf { it.totals.carbs }, parts.sumOf { it.totals.fat })
    val count = if (portions > 0) portions else 1.0
    val without = parts.count { it.grams == null }
    val given = finalWeight?.takeIf { it > 0 }
    val summed = if (without == 0) parts.sumOf { it.grams ?: 0.0 } else 0.0
    val grams = given ?: summed.takeIf { it > 0 }
    return MealFacts(
        totals, scaleExact(totals, "unit", 1 / count), grams?.let { perBasis(totals, "g", it) }, grams, grams?.let { it / count },
        weightFromParts = given == null, partsWithoutWeight = without,
    )
}

/** The meal closest to an hour of the day: the first choice wherever one has to be picked. */
fun mealForHour(hour: Int): String = when (hour) { in 4..10 -> "breakfast"; in 11..15 -> "lunch"; in 18..22 -> "dinner"; else -> "snack" }

// --- Serving or weight (packages/core/src/nutrition.ts) ---------------------------------

/** The name in the app's language, or the other one when that is missing. */
fun localized(he: String?, en: String?, language: String): String {
    val first = if (language == "en") en else he
    val second = if (language == "en") he else en
    return if (!first.isNullOrBlank()) first else second ?: ""
}

/** A stored name shown in the app's language when the entry came from a base food. */
fun localizedOr(stored: String?, both: Bilingual?, language: String): String? =
    both?.let { localized(it.he, it.en, language).ifEmpty { null } } ?: stored

/** A food with servings opens on its first serving; one without is logged by weight. */
fun defaultLogMode(food: BaseFood): String = if (food.servings.isNotEmpty()) "serving" else "weight"

/** The mode an entry was logged in; rows from before modes existed follow their unit. */
fun modeOfUnit(unit: String): String = if (unit == "unit") "serving" else "weight"

/** Whether a stored unit fits a mode: servings are counted as units, weight in grams or ml. */
fun unitFitsMode(unit: String, mode: String): Boolean = if (mode == "serving") unit == "unit" else unit != "unit"

/** How an entry of a base food is stored. [per] is per one serving (serving mode) or per 100 g (weight). */
data class BaseFoodLog(val mode: String, val unit: String, val amount: Double, val per: Nutrients, val serving: Serving?, val grams: Double)

/**
 * Turns "2 slices" or "60 g" of a base food into an entry. A serving is stored as a unit whose
 * values are the 100 g values scaled to its weight, so both add up to the same totals.
 * Null when the amount is not positive or the serving is not the food's.
 */
fun baseFoodLog(food: BaseFood, mode: String, quantity: Double, servingKey: String?): BaseFoodLog? {
    if (!(quantity > 0)) return null
    if (mode == "weight") return BaseFoodLog(mode, "g", quantity, food.per100, null, quantity)
    val serving = food.servings.firstOrNull { it.key == servingKey } ?: return null
    if (!(serving.grams > 0)) return null
    val f = serving.grams / 100.0
    val p = food.per100
    return BaseFoodLog(mode, "unit", quantity, Nutrients(p.calories * f, p.protein * f, p.carbs * f, p.fat * f), serving, quantity * serving.grams)
}

/**
 * Days folded into weeks of seven counted back from the last day, so the newest week is whole.
 * Each bar is the week's average logged day; a day still going is left out unless it is the only one.
 */
fun weeklyTotals(days: List<DayTotal>, inProgress: String?): List<DayTotal> {
    val weeks = mutableListOf<DayTotal>()
    var end = days.size
    while (end > 0) {
        val chunk = days.subList(maxOf(0, end - 7), end)
        val loggedAll = chunk.filter { it.entries > 0 }
        val finished = loggedAll.filter { it.day != inProgress }
        val logged = if (finished.isNotEmpty()) finished else loggedAll
        val sum = sumNutrients(logged.map { Nutrients(it.calories, it.protein, it.carbs, it.fat) })
        val n = maxOf(1, logged.size)
        weeks += DayTotal(
            chunk.first().day, loggedAll.sumOf { it.entries },
            floor(sum.calories / n + 0.5), round1(sum.protein / n), round1(sum.carbs / n), round1(sum.fat / n),
        )
        end -= 7
    }
    return weeks.reversed()
}

/** Values per 100 g/ml or per unit are plausible (the server rejects the rest). */
fun plausiblePer(unit: String, n: Nutrients): Boolean =
    if (unit == "unit") n.calories <= 5000 && n.protein + n.carbs + n.fat <= 1000
    else n.calories <= 950 && n.protein + n.carbs + n.fat <= 100.5

/** "150", "1.5" or "0.25": up to two decimals from 1 up, and below 1 as many as it takes to never show 0. */
fun plainNumber(v: Double): String = decimal(v, if (kotlin.math.abs(v) >= 100) 1 else 2, 2)

/** Whole numbers from 10 up, one decimal below (3.5 g of fat, 120 g of protein). */
fun displayNumber(v: Double): String {
    if (kotlin.math.abs(v) >= 10) return floor(v + 0.5).toLong().toString().reversed().chunked(3).joinToString(",").reversed()
    val r = floor(v * 10 + 0.5) / 10
    return if (r == floor(r)) r.toLong().toString() else r.toString()
}

class BuiltinFood(
    val key: String, val he: String, val en: String, val emoji: String, val unit: String, val serving: Double,
    val calories: Double, val protein: Double, val carbs: Double, val fat: Double,
    val unitLabelHe: String? = null, val unitLabelEn: String? = null,
) {
    fun name(language: String) = if (language == "he") he else en
    fun unitLabel(language: String) = if (language == "he") unitLabelHe else unitLabelEn
    val per get() = Nutrients(calories, protein, carbs, fat)
}

val BUILTIN_FOODS: List<BuiltinFood> = listOf(
    BuiltinFood("egg", "ביצה", "Egg", "🥚", "unit", 1.0, 72.0, 6.3, 0.4, 4.8, "ביצה", "egg"),
    BuiltinFood("chicken-breast", "חזה עוף מבושל", "Chicken breast, cooked", "🍗", "g", 150.0, 165.0, 31.0, 0.0, 3.6),
    BuiltinFood("schnitzel", "שניצל עוף", "Chicken schnitzel", "🍗", "g", 150.0, 270.0, 22.0, 12.0, 15.0),
    BuiltinFood("turkey-deli", "פסטרמה הודו", "Turkey breast deli", "🥪", "g", 50.0, 104.0, 17.0, 3.0, 2.0),
    BuiltinFood("ground-beef", "בשר בקר טחון, מבושל", "Ground beef, cooked", "🥩", "g", 150.0, 250.0, 26.0, 0.0, 15.0),
    BuiltinFood("salmon", "סלמון אפוי", "Salmon, baked", "🐟", "g", 150.0, 206.0, 22.0, 0.0, 13.0),
    BuiltinFood("tuna", "טונה במים", "Tuna in water", "🐟", "g", 80.0, 116.0, 26.0, 0.0, 1.0),
    BuiltinFood("tofu", "טופו", "Tofu, firm", "🧈", "g", 100.0, 144.0, 17.0, 3.0, 9.0),
    BuiltinFood("protein-powder", "אבקת חלבון", "Protein powder", "🥤", "unit", 1.0, 120.0, 24.0, 3.0, 1.5, "מנה (30 גרם)", "scoop (30 g)"),
    BuiltinFood("cottage", "קוטג' 5%", "Cottage cheese 5%", "🧀", "g", 125.0, 95.0, 11.0, 1.5, 5.0),
    BuiltinFood("white-cheese", "גבינה לבנה 5%", "Soft white cheese 5%", "🧀", "g", 50.0, 96.0, 9.0, 3.5, 5.0),
    BuiltinFood("yellow-cheese", "גבינה צהובה 28%", "Yellow cheese 28%", "🧀", "g", 30.0, 350.0, 26.0, 0.0, 28.0),
    BuiltinFood("yogurt", "יוגורט 3%", "Plain yogurt 3%", "🥛", "g", 200.0, 63.0, 3.5, 4.7, 3.0),
    BuiltinFood("greek-yogurt", "יוגורט יווני 0%", "Greek yogurt 0%", "🥛", "g", 150.0, 59.0, 10.0, 3.6, 0.4),
    BuiltinFood("milk", "חלב 3%", "Milk 3%", "🥛", "ml", 200.0, 60.0, 3.3, 4.7, 3.0),
    BuiltinFood("bread-whole", "לחם מלא", "Whole wheat bread", "🍞", "unit", 1.0, 75.0, 3.6, 13.0, 1.0, "פרוסה", "slice"),
    BuiltinFood("bread-white", "לחם לבן", "White bread", "🍞", "unit", 1.0, 80.0, 2.7, 15.0, 1.0, "פרוסה", "slice"),
    BuiltinFood("pita", "פיתה", "Pita", "🫓", "unit", 1.0, 240.0, 8.0, 49.0, 1.0, "פיתה", "pita"),
    BuiltinFood("rice", "אורז לבן מבושל", "White rice, cooked", "🍚", "g", 150.0, 130.0, 2.7, 28.0, 0.3),
    BuiltinFood("pasta", "פסטה מבושלת", "Pasta, cooked", "🍝", "g", 180.0, 158.0, 5.8, 31.0, 0.9),
    BuiltinFood("couscous", "קוסקוס מבושל", "Couscous, cooked", "🍚", "g", 150.0, 112.0, 3.8, 23.0, 0.2),
    BuiltinFood("bulgur", "בורגול מבושל", "Bulgur, cooked", "🍚", "g", 150.0, 83.0, 3.1, 19.0, 0.2),
    BuiltinFood("quinoa", "קינואה מבושלת", "Quinoa, cooked", "🍚", "g", 150.0, 120.0, 4.4, 21.0, 1.9),
    BuiltinFood("oats", "שיבולת שועל", "Rolled oats", "🥣", "g", 40.0, 389.0, 17.0, 66.0, 7.0),
    BuiltinFood("granola", "גרנולה", "Granola", "🥣", "g", 50.0, 471.0, 10.0, 64.0, 20.0),
    BuiltinFood("potato", "תפוח אדמה אפוי", "Potato, baked", "🥔", "g", 200.0, 93.0, 2.5, 21.0, 0.1),
    BuiltinFood("sweet-potato", "בטטה אפויה", "Sweet potato, baked", "🍠", "g", 200.0, 90.0, 2.0, 21.0, 0.2),
    BuiltinFood("corn", "תירס", "Corn", "🌽", "g", 100.0, 96.0, 3.4, 21.0, 1.5),
    BuiltinFood("pizza", "פיצה", "Pizza", "🍕", "unit", 1.0, 285.0, 12.0, 36.0, 10.0, "משולש", "slice"),
    BuiltinFood("hummus", "חומוס (ממרח)", "Hummus", "🫘", "g", 60.0, 260.0, 7.0, 13.0, 20.0),
    BuiltinFood("tahini", "טחינה גולמית", "Raw tahini", "🥣", "g", 20.0, 600.0, 17.0, 21.0, 54.0),
    BuiltinFood("chickpeas", "גרגרי חומוס מבושלים", "Chickpeas, cooked", "🫘", "g", 100.0, 164.0, 8.9, 27.0, 2.6),
    BuiltinFood("lentils", "עדשים מבושלות", "Lentils, cooked", "🫘", "g", 150.0, 116.0, 9.0, 20.0, 0.4),
    BuiltinFood("falafel", "פלאפל", "Falafel", "🧆", "unit", 1.0, 57.0, 2.3, 5.4, 3.0, "כדור", "ball"),
    BuiltinFood("peanut-butter", "חמאת בוטנים", "Peanut butter", "🥜", "g", 20.0, 588.0, 25.0, 20.0, 50.0),
    BuiltinFood("banana", "בננה", "Banana", "🍌", "unit", 1.0, 105.0, 1.3, 27.0, 0.4, "בננה", "banana"),
    BuiltinFood("apple", "תפוח", "Apple", "🍎", "unit", 1.0, 95.0, 0.5, 25.0, 0.3, "תפוח", "apple"),
    BuiltinFood("orange", "תפוז", "Orange", "🍊", "unit", 1.0, 62.0, 1.2, 15.0, 0.2, "תפוז", "orange"),
    BuiltinFood("date", "תמר מג'הול", "Medjool date", "🌴", "unit", 1.0, 66.0, 0.4, 18.0, 0.0, "תמר", "date"),
    BuiltinFood("grapes", "ענבים", "Grapes", "🍇", "g", 150.0, 69.0, 0.7, 18.0, 0.2),
    BuiltinFood("watermelon", "אבטיח", "Watermelon", "🍉", "g", 300.0, 30.0, 0.6, 7.6, 0.2),
    BuiltinFood("avocado", "אבוקדו", "Avocado", "🥑", "g", 70.0, 160.0, 2.0, 9.0, 15.0),
    BuiltinFood("tomato", "עגבנייה", "Tomato", "🍅", "g", 120.0, 18.0, 0.9, 3.9, 0.2),
    BuiltinFood("cucumber", "מלפפון", "Cucumber", "🥒", "g", 120.0, 15.0, 0.7, 3.6, 0.1),
    BuiltinFood("vegetables", "סלט ירקות (בלי רוטב)", "Vegetable salad, no dressing", "🥗", "g", 200.0, 25.0, 1.0, 5.0, 0.2),
    BuiltinFood("almonds", "שקדים", "Almonds", "🌰", "g", 30.0, 579.0, 21.0, 22.0, 50.0),
    BuiltinFood("walnuts", "אגוזי מלך", "Walnuts", "🌰", "g", 30.0, 654.0, 15.0, 14.0, 65.0),
    BuiltinFood("olive-oil", "שמן זית", "Olive oil", "🫒", "unit", 1.0, 119.0, 0.0, 0.0, 13.5, "כף", "tbsp"),
    BuiltinFood("honey", "דבש", "Honey", "🍯", "unit", 1.0, 21.0, 0.0, 5.8, 0.0, "כפית", "tsp"),
    BuiltinFood("sugar", "סוכר", "Sugar", "🍬", "unit", 1.0, 16.0, 0.0, 4.0, 0.0, "כפית", "tsp"),
    BuiltinFood("chocolate", "שוקולד חלב", "Milk chocolate", "🍫", "g", 25.0, 535.0, 7.7, 59.0, 30.0),
    BuiltinFood("bamba", "במבה", "Bamba", "🥜", "g", 25.0, 540.0, 15.0, 41.0, 34.0),
    BuiltinFood("orange-juice", "מיץ תפוזים", "Orange juice", "🧃", "ml", 250.0, 45.0, 0.7, 10.0, 0.2),
    BuiltinFood("cola", "קולה", "Cola", "🥤", "ml", 330.0, 42.0, 0.0, 10.6, 0.0),
    BuiltinFood("beer", "בירה", "Beer", "🍺", "ml", 330.0, 43.0, 0.5, 3.6, 0.0),
    BuiltinFood("wine", "יין אדום", "Red wine", "🍷", "ml", 150.0, 85.0, 0.1, 2.6, 0.0),
)

fun builtinFood(key: String): BuiltinFood? = BUILTIN_FOODS.firstOrNull { it.key == key }
