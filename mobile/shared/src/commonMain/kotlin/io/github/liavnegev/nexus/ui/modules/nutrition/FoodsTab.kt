@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.ui.text.font.FontWeight
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.size
import androidx.compose.ui.unit.dp
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SnackbarHostState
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
import androidx.compose.ui.text.style.TextOverflow
import io.github.liavnegev.nexus.data.repo.FoodDraft
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.NutritionFood
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.modules.finance.RequestError
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

@Composable
internal fun FoodsTab(model: NutritionModel, data: NutritionDay, snackbar: SnackbarHostState) {
    var editing by remember { mutableStateOf<NutritionFood?>(null) }
    var creating by remember { mutableStateOf(false) }
    LazyColumn(contentPadding = androidx.compose.foundation.layout.PaddingValues(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                MutedText(stringResource(Res.string.nutrition_foods_hint))
                if (!model.readOnly) NxButton(stringResource(Res.string.nutrition_foods_new), { creating = true }, icon = Lucide.Plus)
            }
        }
        if (data.foods.isEmpty()) item { NxCard { MutedText(stringResource(Res.string.nutrition_foods_empty)) } }
        else item {
            NxCard(padding = androidx.compose.foundation.layout.PaddingValues(0.dp), spacing = 0.dp) {
                data.foods.forEachIndexed { i, f ->
                    if (i > 0) NxDivider()
                    FoodRow(f, !model.readOnly) { editing = f }
                }
            }
        }
    }
    if (creating) FoodSheet(model, null) { creating = false }
    editing?.let { FoodSheet(model, it) { editing = null } }
}

@Composable
private fun FoodRow(f: NutritionFood, enabled: Boolean, onOpen: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onOpen).padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(f.emoji ?: "🍽️", style = MaterialTheme.typography.titleMedium)
        Column(Modifier.weight(1f)) {
            Text(f.name, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(kcalText(kotlin.math.floor(f.calories + 0.5)) + " " + basisText(f.unit, f.unitLabel) + " · " + macroLine(f.protein, f.carbs, f.fat), style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted)
        }
        if (f.favorite) Icon(Lucide.Star, null, tint = nexusPalette().accent, modifier = Modifier.size(16.dp))
    }
}

@Composable
private fun FoodSheet(model: NutritionModel, food: NutritionFood?, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(food?.name ?: "") }
    var emoji by remember { mutableStateOf(food?.emoji ?: "") }
    var unit by remember { mutableStateOf(food?.unit ?: "g") }
    var unitLabel by remember { mutableStateOf(food?.unitLabel ?: "") }
    var serving by remember { mutableStateOf(plainNumber(food?.serving ?: 100.0)) }
    var cal by remember { mutableStateOf(food?.let { plainNumber(it.calories) } ?: "") }
    var pro by remember { mutableStateOf(food?.let { plainNumber(it.protein) } ?: "") }
    var carb by remember { mutableStateOf(food?.let { plainNumber(it.carbs) } ?: "") }
    var fat by remember { mutableStateOf(food?.let { plainNumber(it.fat) } ?: "") }
    var favorite by remember { mutableStateOf(food?.favorite ?: false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<RequestError?>(null) }
    var confirm by remember { mutableStateOf(false) }
    fun num(s: String) = if (s.isBlank()) 0.0 else parseNum(s)
    val per = Nutrients(num(cal) ?: -1.0, num(pro) ?: -1.0, num(carb) ?: -1.0, num(fat) ?: -1.0)
    val servingValue = parseNum(serving)
    val valid = name.isNotBlank() && cal.isNotBlank() && per.calories >= 0 && per.protein >= 0 && per.carbs >= 0 && per.fat >= 0 && servingValue != null && servingValue > 0 && plausiblePer(unit, per)
    val gramShort = stringResource(Res.string.nutrition_grams_short)
    val basis = if (unit == "unit") stringResource(Res.string.nutrition_per_unit) else basisText(unit, null)
    fun run(block: suspend (String) -> NutritionDay) {
        busy = true
        scope.launch { val r = model.mutate(block); busy = false; if (r == null) onClose() else error = r }
    }
    ModalBottomSheet(onDismissRequest = onClose, containerColor = nexusPalette().surface, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = NexusSpace.lg).padding(bottom = NexusSpace.xl).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            stringResource(if (food == null) Res.string.nutrition_foods_new else Res.string.nutrition_foods_edit).let { Text(it, style = NexusType.pageTitle(it)) }
            Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                NxTextField(emoji, { emoji = it.take(4) }, singleLine = true, modifier = Modifier.weight(1f), label = stringResource(Res.string.nutrition_foods_emoji))
                NxTextField(name, { name = it.take(80) }, singleLine = true, modifier = Modifier.weight(3f), label = stringResource(Res.string.nutrition_food_name))
            }
            Text(stringResource(Res.string.nutrition_foods_counted_by), style = NexusType.label, color = nexusPalette().muted)
            NxSegmented(
                listOf("g" to stringResource(Res.string.nutrition_foods_opt_g), "ml" to stringResource(Res.string.nutrition_foods_opt_ml), "unit" to stringResource(Res.string.nutrition_foods_opt_unit)), unit,
                { u ->
                    unit = u
                    val s = servingValue ?: 0.0
                    if (u == "unit" && s >= 10) serving = "1"
                    if (u != "unit" && s < 10) serving = "100"
                },
            )
            if (unit == "unit") NxTextField(unitLabel, { unitLabel = it.take(30) }, singleLine = true, modifier = Modifier.fillMaxWidth(), label = stringResource(Res.string.nutrition_foods_unit_label), placeholder = stringResource(Res.string.nutrition_foods_unit_label_placeholder))
            Text(stringResource(Res.string.nutrition_foods_values_for, basis), style = NexusType.label, color = nexusPalette().muted)
            NumberField(cal, stringResource(Res.string.nutrition_kcal_unit)) { cal = it }
            NumberField(pro, stringResource(Res.string.nutrition_macro_protein) + " ($gramShort)") { pro = it }
            NumberField(carb, stringResource(Res.string.nutrition_macro_carbs) + " ($gramShort)") { carb = it }
            NumberField(fat, stringResource(Res.string.nutrition_macro_fat) + " ($gramShort)") { fat = it }
            NumberField(serving, stringResource(Res.string.nutrition_foods_serving, unitName(unit, unitLabel.trim().ifEmpty { null }))) { serving = it }
            Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(favorite, { favorite = it }, colors = CheckboxDefaults.colors(checkedColor = nexusPalette().accent, checkmarkColor = nexusPalette().accentFg)); Text(stringResource(Res.string.nutrition_foods_favorite)) }
            error?.let { Text(errorText(it), color = nexusPalette().danger) }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                if (food != null) NxButton(
                    stringResource(if (confirm) Res.string.nutrition_confirm_delete else Res.string.nutrition_delete),
                    { if (confirm) run { model.repo.deleteFood(food.id, it) } else confirm = true },
                    variant = if (confirm) NxButtonVariant.Danger else NxButtonVariant.Ghost, enabled = !busy, icon = Lucide.Trash2,
                ) else Column {}
                Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    NxButton(stringResource(Res.string.nutrition_cancel), onClose, variant = NxButtonVariant.Outline)
                    NxButton(stringResource(Res.string.nutrition_save), {
                        val draft = FoodDraft(name.trim(), emoji.trim().ifEmpty { null }, unit, if (unit == "unit") unitLabel.trim().ifEmpty { null } else null, servingValue!!, per, favorite)
                        run { shown -> if (food == null) model.repo.createFood(draft, shown) else model.repo.updateFood(food.id, draft, shown) }
                    }, enabled = !busy && valid)
                }
            }
        }
    }
}
