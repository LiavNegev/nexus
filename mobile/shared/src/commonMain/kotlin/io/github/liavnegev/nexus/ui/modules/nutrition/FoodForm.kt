@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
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
import io.github.liavnegev.nexus.data.repo.FoodDraft
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.NutritionFood
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

/** New food, or [food] being edited. */
@Composable
internal fun FoodSheet(model: NutritionModel, food: NutritionFood?, onClose: () -> Unit) {
    ModalBottomSheet(onDismissRequest = onClose, containerColor = nexusPalette().surface, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().imePadding().padding(horizontal = NexusSpace.lg)) {
            StepBody {
                stringResource(if (food == null) Res.string.nutrition_foods_new else Res.string.nutrition_foods_edit).let { Text(it, style = NexusType.pageTitle(it)) }
                FoodForm(model, food, onCancel = onClose) { onClose() }
            }
        }
    }
}

/** The fields of an own food. [onSaved] gets the food as the server stored it (null when it was deleted). */
@Composable
internal fun FoodForm(
    model: NutritionModel, food: NutritionFood?, barcode: String? = null, name: String = "",
    saveLabel: String = stringResource(Res.string.nutrition_save), onCancel: () -> Unit, onSaved: (NutritionFood?) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var foodName by remember { mutableStateOf(food?.name ?: name) }
    var altName by remember { mutableStateOf(food?.altName ?: "") }
    var code by remember { mutableStateOf(food?.barcode ?: barcode ?: "") }
    var emoji by remember { mutableStateOf(food?.emoji ?: "") }
    val state = remember { FoodValuesState(food) }
    val options = state.options
    var usual by remember { mutableStateOf(food?.let { inputFor(it.serving, it.unit, options) }) }
    // Until it is chosen: 100 g, or one unit.
    val shownUsual = (usual ?: AmountInput.of(if (state.counted) 1.0 else 100.0, options.first())).fit(options)
    var favorite by remember { mutableStateOf(food?.favorite ?: false) }
    var scanning by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<NutritionError?>(null) }
    var confirm by remember { mutableStateOf(false) }

    val per = state.per
    val codeOk = code.isBlank() || cleanBarcode(code) != null
    val serving = shownUsual.stored?.let { convertAmount(it.amount, it.unit, state.unit, state.unitWeight) }?.takeIf { it > 0 }
    val valid = foodName.isNotBlank() && per != null && codeOk && unitWeightOk(state.weight) && serving != null

    fun run(block: suspend (String) -> NutritionDay) {
        busy = true
        val before = model.data?.foods.orEmpty().map { it.id }.toSet()
        scope.launch {
            var after: NutritionDay? = null
            val r = model.mutate { shown -> block(shown).also { after = it } }
            busy = false
            if (r == null) onSaved(after?.foods?.firstOrNull { if (food != null) it.id == food.id else it.id !in before }) else error = r
        }
    }

    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.Bottom) {
        NxTextField(emoji, { emoji = it.take(8) }, Modifier.weight(1f), label = stringResource(Res.string.nutrition_foods_emoji))
        NxTextField(foodName, { foodName = it.take(NAME_MAX) }, Modifier.weight(3f), label = stringResource(Res.string.nutrition_food_name))
    }
    BasisFields(state)
    AmountField(shownUsual, options, stringResource(Res.string.nutrition_usual_amount)) { usual = it }
    NxTextField(altName, { altName = it.take(NAME_MAX) }, Modifier.fillMaxWidth(), label = stringResource(Res.string.nutrition_alt_name))
    NxTextField(
        code, { text -> code = text.filter { it.isDigit() }.take(14) }, Modifier.fillMaxWidth(), label = stringResource(Res.string.nutrition_barcode),
        isError = !codeOk, supportingText = if (codeOk) null else stringResource(Res.string.nutrition_barcode_invalid),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        trailingIcon = { NxIconButton(Lucide.ScanBarcode, stringResource(Res.string.nutrition_scan), onClick = { scanning = true }, needsServer = false) },
    )
    CheckRow(favorite, stringResource(Res.string.nutrition_foods_favorite)) { favorite = it }
    error?.let { ErrorLine(errorText(it)) }
    // Wraps under each other on a narrow phone, so no label is cut.
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm, Alignment.End), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        if (food != null) NxButton(
            stringResource(if (confirm) Res.string.nutrition_confirm_delete else Res.string.nutrition_delete),
            { if (confirm) run { model.repo.deleteFood(food.id, it) } else confirm = true },
            variant = if (confirm) NxButtonVariant.Danger else NxButtonVariant.Ghost, enabled = !busy, icon = Lucide.Trash2,
        )
        NxButton(stringResource(Res.string.nutrition_cancel), onCancel, variant = NxButtonVariant.Outline, needsServer = false)
        NxButton(saveLabel, {
            val draft = FoodDraft(
                foodName.trim(), emoji.trim().ifEmpty { null }, state.unit, state.sentLabel, serving!!, per!!, favorite,
                altName = altName.trim().ifEmpty { null }, barcode = cleanBarcode(code), unitKind = state.sentKind, unitWeight = state.unitWeight,
            )
            run { shown -> if (food == null) model.repo.createFood(draft, shown) else model.repo.updateFood(food.id, draft, shown) }
        }, enabled = !busy && valid)
    }
    if (scanning) ScannerDialog({ scanning = false }) { code = it; scanning = false }
}
