package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import io.github.liavnegev.nexus.data.repo.MealDraft
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.SavedMeal
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import io.github.liavnegev.nexus.ui.modules.finance.RequestError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

/** The server keeps at most this many foods in one meal. */
private const val MAX_ITEMS = 60

private data class EditItem(val key: Int, val pick: FoodPick, val input: AmountInput)

private sealed interface EditorPage {
    data object Meal : EditorPage
    data object Add : EditorPage
    data class Item(val key: Int) : EditorPage
}

/** A new saved meal, or [meal] being edited: its foods, their amounts, and what one portion adds up to. */
@Composable
internal fun MealEditor(model: NutritionModel, data: NutritionDay, meal: SavedMeal?, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val language = LocalUiLanguage.current
    val p = nexusPalette()
    var name by remember { mutableStateOf(meal?.name ?: "") }
    var emoji by remember { mutableStateOf(meal?.emoji ?: "") }
    var portions by remember { mutableStateOf(inputNumber(meal?.portions ?: 1.0)) }
    var favorite by remember { mutableStateOf(meal?.favorite ?: false) }
    val items = remember {
        mutableStateListOf<EditItem>().apply { meal?.items?.forEachIndexed { i, item -> itemPick(item, data.foods, language, "i$i").let { (pick, input) -> add(EditItem(i, pick, input)) } } }
    }
    var nextKey by remember { mutableStateOf(items.size) }
    var page by remember { mutableStateOf<EditorPage>(EditorPage.Meal) }
    var changed by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<RequestError?>(null) }
    val count = parseNum(portions)?.takeIf { it > 0 && it <= 1000 }
    val drafts = items.map { it.pick.mealItem(it.input) }
    val valid = name.isNotBlank() && count != null && drafts.isNotEmpty() && drafts.all { it != null }
    val title = stringResource(when (page) { EditorPage.Meal -> if (meal == null) Res.string.nutrition_meal_new else Res.string.nutrition_meal_edit; EditorPage.Add -> Res.string.nutrition_meal_add_item; is EditorPage.Item -> Res.string.nutrition_amount })

    // Back and the X step out of a food first, and never drop changes without asking.
    val close = { if (page != EditorPage.Meal) page = EditorPage.Meal else if (changed) leaving = true else onClose() }
    FullScreenDialog(title, close) {
        Column(Modifier.fillMaxWidth().padding(horizontal = NexusSpace.lg)) {
            when (val at = page) {
                EditorPage.Add -> FoodFlow(model, data, FoodStep.Search, FoodTarget.Item { pick, input ->
                    items += EditItem(nextKey++, pick, input)
                    changed = true
                    page = EditorPage.Meal
                })
                is EditorPage.Item -> StepBody {
                    val index = items.indexOfFirst { it.key == at.key }
                    if (index >= 0) ItemAmount(model, items[index], language) { items[index] = it; changed = true; page = EditorPage.Meal }
                }
                EditorPage.Meal -> StepBody {
                    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.Bottom) {
                        NxTextField(emoji, { emoji = it.take(8); changed = true }, Modifier.weight(1f), label = stringResource(Res.string.nutrition_foods_emoji))
                        NxTextField(name, { name = it.take(NAME_MAX); changed = true }, Modifier.weight(3f), label = stringResource(Res.string.nutrition_food_name))
                    }
                    NumberField(portions, stringResource(Res.string.nutrition_meal_portions)) { portions = it; changed = true }
                    stringResource(Res.string.nutrition_meal_items).let { Text(it, style = NexusType.cardTitle(it), color = p.text) }
                    if (items.isEmpty()) MutedText(stringResource(Res.string.nutrition_meal_items_empty))
                    else Column {
                        items.forEachIndexed { i, item ->
                            if (i > 0) NxDivider()
                            ItemRow(item, onOpen = { page = EditorPage.Item(item.key) }) { items.remove(item); changed = true }
                        }
                    }
                    if (items.map { it.pick }.anyOff()) OffNotice()
                    NxButton(stringResource(Res.string.nutrition_meal_add_item), { page = EditorPage.Add }, variant = NxButtonVariant.Outline, icon = Lucide.Plus, fullWidth = true, enabled = items.size < MAX_ITEMS)
                    Text(stringResource(Res.string.nutrition_meal_per_portion), style = NexusType.label, color = p.muted)
                    TotalsRow(count?.takeIf { items.isNotEmpty() }?.let { n -> perPortion(items.mapNotNull { it.pick.exactTotals(it.input) }, n) })
                    CheckRow(favorite, stringResource(Res.string.nutrition_foods_favorite)) { favorite = it; changed = true }
                    error?.let { ErrorLine(errorText(it)) }
                    NxButton(stringResource(Res.string.nutrition_save), fullWidth = true, enabled = !busy && valid, onClick = {
                        busy = true
                        scope.launch {
                            val r = model.mutateMeals { model.repo.saveMeal(meal?.id, MealDraft(name.trim(), emoji.trim().ifEmpty { null }, count!!, favorite, drafts.filterNotNull())) }
                            busy = false
                            if (r == null) onClose() else error = r
                        }
                    })
                }
            }
        }
    }
    if (leaving) ConfirmDialog(
        stringResource(Res.string.nutrition_discard_title), stringResource(Res.string.nutrition_discard_body), stringResource(Res.string.nutrition_discard),
        onCancel = { leaving = false }, needsServer = false, onConfirm = onClose,
    )
}

@Composable
private fun ItemRow(item: EditItem, onOpen: () -> Unit, onRemove: () -> Unit) {
    val p = nexusPalette()
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(vertical = NexusSpace.sm), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Text(item.pick.emoji ?: "🍽️", style = MaterialTheme.typography.titleMedium)
        Column(Modifier.weight(1f)) {
            Text(item.pick.name, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), color = p.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                (item.input.value?.let { optionAmountText(it, item.input.option) } ?: "–") + " · " + kcalText(item.pick.totals(item.input)?.calories ?: 0.0),
                style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = p.muted,
            )
        }
        NxIconButton(Lucide.X, stringResource(Res.string.nutrition_meal_remove_item, item.pick.name), onClick = onRemove, tint = p.muted, needsServer = false)
    }
}

/** Changes how much of one food is in the meal. */
@Composable
private fun ItemAmount(model: NutritionModel, item: EditItem, language: String, onSave: (EditItem) -> Unit) {
    var pick by remember { mutableStateOf(item.pick) }
    var input by remember { mutableStateOf(item.input) }
    // An item read from a saved meal knows only its own serving; the food brings the others.
    LaunchedEffect(Unit) {
        val id = pick.base?.takeIf { it.slug.isEmpty() }?.id ?: return@LaunchedEffect
        try {
            val full = basePick(model.repo.baseFood(id), language, pick.key)
            // The serving may be gone from the source since: then what was saved stays.
            val option = full.options.firstOrNull { it.id == input.option.id } ?: return@LaunchedEffect
            pick = full.copy(start = item.input.fit(full.options))
            input = input.copy(option = option)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) { /* the amount can still be changed in the units it has */ }
    }
    PickAmount(pick, input) { input = it }
    if (pick.base?.source == "off") OffNotice()
    NxButton(stringResource(Res.string.nutrition_save), { onSave(item.copy(pick = pick, input = input)) }, fullWidth = true, enabled = pick.totals(input) != null, needsServer = false)
}
