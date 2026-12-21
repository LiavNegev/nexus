@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.font.FontWeight
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import io.github.liavnegev.nexus.data.repo.BaseFood
import io.github.liavnegev.nexus.data.repo.NewEntry
import io.github.liavnegev.nexus.data.repo.Serving
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.modules.finance.RequestError
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

/** Anything that can be logged: a recent food, a saved one, a base food or one from the built-in list. */
internal data class Candidate(
    val id: String, val source: String, val name: String, val emoji: String?, val unit: String, val unitLabel: String?,
    val serving: Double, val per: Nutrients, val foodId: String?, val builtinKey: String?,
    /** Every name it can be found by: both languages for base and built-in foods. */
    val search: List<String> = listOf(name),
    /** Set for foods of the shared database, which are logged by serving or by weight. */
    val base: BaseFood? = null,
    /** How it was logged last time (recent base foods). */
    val mode: String? = null,
    val servingKey: String? = null,
)

private const val MAX_RESULTS = 30

private fun fromBase(food: BaseFood, id: String, source: String, language: String) = Candidate(
    id, source, localized(food.nameHe, food.nameEn, language), food.emoji, "g", null, 100.0, food.per100, null, null,
    search = listOf(food.nameHe, food.nameEn), base = food,
)

/** Builds the searchable list: recent, saved, base, then built-in; the same food shows once, the recent way. */
internal fun buildCandidates(data: NutritionDay, baseFoods: List<BaseFood>, language: String, query: String): List<Candidate> {
    val saved = data.foods.associateBy { it.id }
    val baseById = baseFoods.associateBy { it.id }
    val list = buildList {
        data.recent.forEachIndexed { i, r ->
            // A recent base food opens like the base food, on the mode, serving and amount used last time.
            val base = r.baseFoodId?.let { baseById[it] }
            if (base != null) {
                add(fromBase(base, "r$i", "recent", language).copy(mode = r.logMode, servingKey = r.servingKey, serving = r.lastAmount))
                return@forEachIndexed
            }
            // A recent food that came from a saved or built-in one shows that food's current values: the server logs with them.
            val s = r.foodId?.let { saved[it] }
            val b = r.builtinKey?.let { builtinFood(it) }
            val per = when {
                s != null && s.unit == r.unit -> Nutrients(s.calories, s.protein, s.carbs, s.fat)
                b != null && b.unit == r.unit -> b.per
                else -> Nutrients(r.calories, r.protein, r.carbs, r.fat)
            }
            val name = localizedOr(r.name, r.names, language) ?: r.name
            add(
                Candidate(
                    "r$i", "recent", name, r.emoji, r.unit, localizedOr(r.unitLabel, r.unitLabels, language), r.lastAmount, per, r.foodId, r.builtinKey,
                    search = r.names?.let { listOf(it.he, it.en) } ?: listOf(name),
                ),
            )
        }
        data.foods.forEach { add(Candidate("m${it.id}", "mine", it.name, it.emoji, it.unit, it.unitLabel, it.serving, Nutrients(it.calories, it.protein, it.carbs, it.fat), it.id, null)) }
        baseFoods.forEach { add(fromBase(it, "s${it.id}", "base", language)) }
        BUILTIN_FOODS.forEach {
            add(Candidate("b${it.key}", "builtin", it.name(language), it.emoji, it.unit, it.unitLabel(language), it.serving, it.per, null, it.key, search = listOf(it.he, it.en)))
        }
    }
    val order = mapOf("recent" to 0, "mine" to 1, "base" to 2, "builtin" to 3)
    val seen = mutableSetOf<String>()
    val out = mutableListOf<Candidate>()
    // Hebrew or English finds a food whatever language the app is in.
    for (c in list.map { c -> c to c.search.maxOf { matchScore(it, query) } }.filter { it.second > 0 }
        .sortedWith(compareByDescending<Pair<Candidate, Int>> { it.second }.thenBy { order[it.first.source] }).map { it.first }) {
        val key = c.base?.let { "s:${it.id}" } ?: (c.name.lowercase() + "|" + c.unit)
        if (!seen.add(key)) continue
        out += c
        if (out.size >= MAX_RESULTS) break
    }
    return out
}

@Composable
internal fun AddFoodSheet(model: NutritionModel, data: NutritionDay, meal: String, onClose: () -> Unit) {
    val language = LocalUiLanguage.current
    var query by remember { mutableStateOf("") }
    var picked by remember { mutableStateOf<Candidate?>(null) }
    var manual by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { model.loadBaseFoods() }
    val baseFoods = model.baseFoods
    val results = remember(data, baseFoods, language, query) { buildCandidates(data, baseFoods, language, query) }
    ModalBottomSheet(onDismissRequest = onClose, containerColor = nexusPalette().surface, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = NexusSpace.lg).padding(bottom = NexusSpace.xl).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            stringResource(Res.string.nutrition_add_to, mealName(meal)).let { Text(it, style = NexusType.pageTitle(it)) }
            val p = picked
            when {
                p?.base != null -> BaseAmountStep(model, p, p.base, meal, onBack = { picked = null }, onDone = onClose)
                p != null -> AmountStep(model, p, meal, onBack = { picked = null }, onDone = onClose)
                manual -> ManualStep(model, meal, query, onBack = { manual = false }, onDone = onClose)
                else -> {
                    NxTextField(query, { query = it }, singleLine = true, modifier = Modifier.fillMaxWidth(), placeholder = stringResource(Res.string.nutrition_search_placeholder), label = stringResource(Res.string.nutrition_search), leadingIcon = { Icon(Lucide.Search, null, tint = nexusPalette().muted, modifier = Modifier.size(18.dp)) })
                    results.forEach { c -> CandidateRow(c) { picked = c } }
                    if (results.isEmpty()) MutedText(stringResource(Res.string.nutrition_no_results))
                    NxButton(stringResource(Res.string.nutrition_manual), { manual = true }, variant = NxButtonVariant.Outline, icon = Lucide.Plus, fullWidth = true)
                    MutedText(stringResource(Res.string.nutrition_builtin_note))
                }
            }
        }
    }
}

@Composable
private fun CandidateRow(c: Candidate, onPick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onPick).padding(vertical = NexusSpace.sm), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(c.emoji ?: "🍽️", style = MaterialTheme.typography.titleMedium)
        Column(Modifier.weight(1f)) {
            Text(c.name, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(kcalText(kotlin.math.floor(c.per.calories + 0.5)) + " " + basisText(c.unit, c.unitLabel) + " · " + macroLine(c.per.protein, c.per.carbs, c.per.fat), style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted)
        }
        if (c.source != "builtin") Text(stringResource(if (c.source == "recent") Res.string.nutrition_source_recent else Res.string.nutrition_source_mine), style = MaterialTheme.typography.labelMedium, color = nexusPalette().muted)
    }
}

@Composable
private fun BackLink(onBack: () -> Unit) {
    NxButton(stringResource(Res.string.nutrition_back_to_search), onBack, variant = NxButtonVariant.Ghost, icon = Lucide.ChevronLeft)
}

@Composable
private fun TotalsRow(t: Nutrients?) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
        @Composable fun cell(value: String, label: String, color: androidx.compose.ui.graphics.Color) = Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(value, style = MaterialTheme.typography.titleMedium.merge(NexusNumbers), color = color)
            Text(label, style = NexusType.label, color = nexusPalette().muted)
        }
        cell(t?.let { displayNumber(it.calories) } ?: "–", stringResource(Res.string.nutrition_kcal_unit), nexusPalette().text)
        cell(t?.let { displayNumber(it.protein) } ?: "–", stringResource(Res.string.nutrition_macro_protein), macroColor("protein"))
        cell(t?.let { displayNumber(it.carbs) } ?: "–", stringResource(Res.string.nutrition_macro_carbs), macroColor("carbs"))
        cell(t?.let { displayNumber(it.fat) } ?: "–", stringResource(Res.string.nutrition_macro_fat), macroColor("fat"))
    }
}

@Composable
private fun AmountStep(model: NutritionModel, c: Candidate, initialMeal: String, onBack: () -> Unit, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var amount by remember { mutableStateOf(plainNumber(c.serving)) }
    var meal by remember { mutableStateOf(initialMeal) }
    var saveFood by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<RequestError?>(null) }
    val value = parseNum(amount)
    val totals = if (value != null && value > 0) scaleNutrients(c.per, c.unit, value) else null
    val canSave = c.source == "recent" && c.foodId == null && c.builtinKey == null
    BackLink(onBack)
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(c.emoji ?: "🍽️", style = MaterialTheme.typography.headlineMedium)
        Column {
            Text(c.name, style = MaterialTheme.typography.titleMedium)
            Text(kcalText(kotlin.math.floor(c.per.calories + 0.5)) + " " + basisText(c.unit, c.unitLabel), style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted)
        }
    }
    NxTextField(
        amount, { amount = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
        label = stringResource(Res.string.nutrition_amount_in, unitName(c.unit, c.unitLabel)),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
    )
    // Quick amounts: the chosen one is outlined, the rest are plain; typing a custom amount selects none.
    FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        amountPresets(c.unit, c.serving).forEach { p ->
            NxButton(amountText(p, c.unit, c.unitLabel), { amount = plainNumber(p) }, variant = if (value == p) NxButtonVariant.Outline else NxButtonVariant.Ghost)
        }
    }
    TotalsRow(totals)
    MealChooser(meal) { meal = it }
    if (canSave) Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(saveFood, { saveFood = it }, colors = CheckboxDefaults.colors(checkedColor = nexusPalette().accent, checkmarkColor = nexusPalette().accentFg)); Text(stringResource(Res.string.nutrition_save_to_mine))
    }
    error?.let { Text(errorText(it), color = nexusPalette().danger) }
    NxButton(stringResource(Res.string.nutrition_add_to, mealName(meal)), fullWidth = true, enabled = !busy && totals != null, onClick = {
        busy = true
        scope.launch {
            val r = model.mutate { shown ->
                model.repo.addEntry(
                    NewEntry(
                        day = shown, meal = meal, name = c.name, emoji = c.emoji, amount = value!!, unit = c.unit, unitLabel = c.unitLabel,
                        per = c.per, foodId = c.foodId, builtinKey = if (c.foodId != null) null else c.builtinKey, saveFood = canSave && saveFood,
                    ),
                    shown,
                )
            }
            busy = false
            if (r == null) onDone() else error = r
        }
    })
}

private val SERVING_PRESETS = listOf(0.5, 1.0, 1.5, 2.0, 3.0)
private fun round1(v: Double) = kotlin.math.floor(v * 10 + 0.5) / 10

/** A base food: by serving (how many of which serving) or by weight (grams), with a live preview. */
@Composable
private fun BaseAmountStep(model: NutritionModel, c: Candidate, base: BaseFood, initialMeal: String, onBack: () -> Unit, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    val language = LocalUiLanguage.current
    val uri = LocalUriHandler.current
    val hasServings = base.servings.isNotEmpty()
    // A food without servings can only be weighed; a recent one opens the way it was logged.
    val startMode = c.mode?.takeIf { it == "weight" || (it == "serving" && hasServings) } ?: defaultLogMode(base)
    val remembered = c.servingKey?.takeIf { key -> base.servings.any { it.key == key } }
    var mode by remember { mutableStateOf(startMode) }
    var servingKey by remember { mutableStateOf(remembered ?: base.servings.firstOrNull()?.key) }
    var quantity by remember { mutableStateOf(plainNumber(if (c.mode == startMode) c.serving else if (startMode == "serving") 1.0 else 100.0)) }
    var meal by remember { mutableStateOf(initialMeal) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<RequestError?>(null) }
    fun label(s: Serving) = localized(s.labelHe, s.labelEn, language)
    val value = parseNum(quantity)
    val log = if (value != null && value > 0) baseFoodLog(base, mode, value, servingKey) else null
    val totals = log?.let { scaleNutrients(it.per, it.unit, it.amount) }
    val serving = base.servings.firstOrNull { it.key == servingKey }

    // Switching keeps the same amount of food: 2 slices of 30 g become 60 g and back.
    fun switchMode(next: String) {
        if (next == mode) return
        if (log != null && next == "weight") quantity = plainNumber(round1(log.grams))
        if (log != null && next == "serving" && serving != null) quantity = plainNumber(round1(log.grams / serving.grams).takeIf { it > 0 } ?: 1.0)
        mode = next
    }

    BackLink(onBack)
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(base.emoji ?: "🍽️", style = MaterialTheme.typography.headlineMedium)
        Column {
            Text(c.name, style = MaterialTheme.typography.titleMedium)
            Text(kcalText(kotlin.math.floor(base.per100.calories + 0.5)) + " " + stringResource(Res.string.nutrition_per100_g), style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted)
        }
    }
    if (hasServings) Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
        Text(stringResource(Res.string.nutrition_log_by), style = NexusType.label, color = nexusPalette().muted)
        NxSegmented(listOf("serving" to stringResource(Res.string.nutrition_by_serving), "weight" to stringResource(Res.string.nutrition_by_weight)), mode, { switchMode(it) })
    }
    if (mode == "serving" && serving != null) {
        if (base.servings.size > 1) Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
            Text(stringResource(Res.string.nutrition_serving_choice), style = NexusType.label, color = nexusPalette().muted)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                base.servings.forEach { s ->
                    NxButton(stringResource(Res.string.nutrition_serving_grams, label(s), plainNumber(s.grams)), { servingKey = s.key }, variant = if (s.key == servingKey) NxButtonVariant.Outline else NxButtonVariant.Ghost)
                }
            }
        }
        NxTextField(
            quantity, { quantity = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            label = stringResource(Res.string.nutrition_amount_in, label(serving)),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        )
        log?.let { MutedText(stringResource(Res.string.nutrition_equals_grams, plainNumber(it.grams))) }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            SERVING_PRESETS.forEach { p ->
                NxButton(amountText(p, "unit", label(serving)), { quantity = plainNumber(p) }, variant = if (value == p) NxButtonVariant.Outline else NxButtonVariant.Ghost)
            }
        }
    } else {
        NxTextField(
            quantity, { quantity = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            label = stringResource(Res.string.nutrition_amount_in, stringResource(Res.string.nutrition_unit_g)),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            amountPresets("g", 100.0).forEach { p ->
                NxButton(amountText(p, "g", null), { quantity = plainNumber(p) }, variant = if (value == p) NxButtonVariant.Outline else NxButtonVariant.Ghost)
            }
        }
    }
    TotalsRow(totals)
    MealChooser(meal) { meal = it }
    MutedText(stringResource(Res.string.nutrition_base_source))
    if (base.sourceUrl.isNotBlank()) NxButton(stringResource(Res.string.nutrition_source_link), { uri.openUri(base.sourceUrl) }, variant = NxButtonVariant.Ghost, icon = Lucide.ExternalLink)
    error?.let { Text(errorText(it), color = nexusPalette().danger) }
    NxButton(stringResource(Res.string.nutrition_add_to, mealName(meal)), fullWidth = true, enabled = !busy && totals != null, onClick = {
        val l = log ?: return@NxButton
        busy = true
        scope.launch {
            val r = model.mutate { shown ->
                model.repo.addEntry(
                    NewEntry(
                        day = shown, meal = meal, name = c.name, emoji = base.emoji, amount = l.amount, unit = l.unit,
                        unitLabel = l.serving?.let { label(it) }, per = l.per, foodId = null, builtinKey = null, saveFood = false,
                        mode = l.mode, baseFoodId = base.id, servingKey = l.serving?.key,
                    ),
                    shown,
                )
            }
            busy = false
            if (r == null) onDone() else error = r
        }
    })
}

/** Free entry: values per serving, or per 100 g with an amount. */
@Composable
private fun ManualStep(model: NutritionModel, initialMeal: String, initialName: String, onBack: () -> Unit, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(initialName) }
    var per100 by remember { mutableStateOf(false) }
    var amount by remember { mutableStateOf("100") }
    var cal by remember { mutableStateOf("") }
    var pro by remember { mutableStateOf("") }
    var carb by remember { mutableStateOf("") }
    var fat by remember { mutableStateOf("") }
    var meal by remember { mutableStateOf(initialMeal) }
    var saveFood by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<RequestError?>(null) }
    fun num(s: String) = if (s.isBlank()) 0.0 else parseNum(s)
    val per = Nutrients(num(cal) ?: -1.0, num(pro) ?: -1.0, num(carb) ?: -1.0, num(fat) ?: -1.0)
    val unit = if (per100) "g" else "unit"
    val grams = if (per100) parseNum(amount) ?: 0.0 else 1.0
    val valid = name.isNotBlank() && cal.isNotBlank() && per.calories >= 0 && per.protein >= 0 && per.carbs >= 0 && per.fat >= 0 && grams > 0 && plausiblePer(unit, per)
    val serving = stringResource(Res.string.nutrition_serving)
    val gramShort = stringResource(Res.string.nutrition_grams_short)
    BackLink(onBack)
    NxTextField(name, { name = it.take(80) }, singleLine = true, modifier = Modifier.fillMaxWidth(), label = stringResource(Res.string.nutrition_food_name))
    NxSegmented(listOf(false to stringResource(Res.string.nutrition_per_serving), true to stringResource(Res.string.nutrition_per100)), per100, { per100 = it })
    NumberField(cal, stringResource(Res.string.nutrition_kcal_unit)) { cal = it }
    NumberField(pro, stringResource(Res.string.nutrition_macro_protein) + " ($gramShort)") { pro = it }
    NumberField(carb, stringResource(Res.string.nutrition_macro_carbs) + " ($gramShort)") { carb = it }
    NumberField(fat, stringResource(Res.string.nutrition_macro_fat) + " ($gramShort)") { fat = it }
    if (per100) NumberField(amount, stringResource(Res.string.nutrition_amount_in, stringResource(Res.string.nutrition_unit_g))) { amount = it }
    MealChooser(meal) { meal = it }
    Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(saveFood, { saveFood = it }, colors = CheckboxDefaults.colors(checkedColor = nexusPalette().accent, checkmarkColor = nexusPalette().accentFg)); Text(stringResource(Res.string.nutrition_save_to_mine)) }
    error?.let { Text(errorText(it), color = nexusPalette().danger) }
    NxButton(stringResource(Res.string.nutrition_add_to, mealName(meal)), fullWidth = true, enabled = !busy && valid, onClick = {
        busy = true
        scope.launch {
            val r = model.mutate { shown ->
                model.repo.addEntry(
                    NewEntry(shown, meal, name.trim(), guessEmoji(name), grams, unit, if (per100) null else serving, per, null, null, saveFood),
                    shown,
                )
            }
            busy = false
            if (r == null) onDone() else error = r
        }
    })
}

@Composable
internal fun NumberField(value: String, label: String, onChange: (String) -> Unit) {
    NxTextField(value, onChange, singleLine = true, modifier = Modifier.fillMaxWidth(), label = label, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
}

/** The web guesses a food emoji from its name (shopping-emoji); the app lets the server's list stand and uses a plate. */
internal fun guessEmoji(@Suppress("UNUSED_PARAMETER") name: String): String? = null
