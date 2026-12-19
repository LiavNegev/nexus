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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import io.github.liavnegev.nexus.data.repo.NewEntry
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.modules.finance.RequestError
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

/** Anything that can be logged: a recent food, a saved one or one from the built-in list. */
internal class Candidate(
    val id: String, val source: String, val name: String, val emoji: String?, val unit: String, val unitLabel: String?,
    val serving: Double, val per: Nutrients, val foodId: String?, val builtinKey: String?,
)

private const val MAX_RESULTS = 30

/** Builds the searchable list: recent first, then saved, then built-in; the same food shows once, the recent way. */
internal fun buildCandidates(data: NutritionDay, language: String, query: String): List<Candidate> {
    val saved = data.foods.associateBy { it.id }
    val list = buildList {
        data.recent.forEachIndexed { i, r ->
            // A recent food that came from a saved or built-in one shows that food's current values: the server logs with them.
            val s = r.foodId?.let { saved[it] }
            val b = r.builtinKey?.let { builtinFood(it) }
            val per = when {
                s != null && s.unit == r.unit -> Nutrients(s.calories, s.protein, s.carbs, s.fat)
                b != null && b.unit == r.unit -> b.per
                else -> Nutrients(r.calories, r.protein, r.carbs, r.fat)
            }
            add(Candidate("r$i", "recent", r.name, r.emoji, r.unit, r.unitLabel, r.lastAmount, per, r.foodId, r.builtinKey))
        }
        data.foods.forEach { add(Candidate("m${it.id}", "mine", it.name, it.emoji, it.unit, it.unitLabel, it.serving, Nutrients(it.calories, it.protein, it.carbs, it.fat), it.id, null)) }
        BUILTIN_FOODS.forEach { add(Candidate("b${it.key}", "builtin", it.name(language), it.emoji, it.unit, it.unitLabel(language), it.serving, it.per, null, it.key)) }
    }
    val order = mapOf("recent" to 0, "mine" to 1, "builtin" to 2)
    val seen = mutableSetOf<String>()
    val out = mutableListOf<Candidate>()
    for (c in list.map { it to matchScore(it.name, query) }.filter { it.second > 0 }
        .sortedWith(compareByDescending<Pair<Candidate, Int>> { it.second }.thenBy { order[it.first.source] }).map { it.first }) {
        if (!seen.add(c.name.lowercase() + "|" + c.unit)) continue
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
    val results = remember(data, language, query) { buildCandidates(data, language, query) }
    ModalBottomSheet(onDismissRequest = onClose, containerColor = nexusPalette().surface, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = NexusSpace.lg).padding(bottom = NexusSpace.xl).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            stringResource(Res.string.nutrition_add_to, mealName(meal)).let { Text(it, style = NexusType.pageTitle(it)) }
            val p = picked
            when {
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
