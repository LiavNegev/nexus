package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.repo.MealDraft
import io.github.liavnegev.nexus.data.repo.Nutrients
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
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

/** The server keeps at most this many foods in one meal. */
private const val MAX_ITEMS = 60
private const val INSTRUCTIONS_MAX = 10_000

/** [saved] = the server has this item already (see mealItem). */
private data class EditItem(val key: Int, val pick: FoodPick, val input: AmountInput, val saved: Boolean)

private sealed interface EditorPage {
    data object Meal : EditorPage
    data object Add : EditorPage
    data class Item(val key: Int) : EditorPage
}

/**
 * A new saved meal or recipe, or [meal] being edited: its foods, their amounts, and what it adds up
 * to. A recipe also has its cooked weight and how it is made; a meal has its time of day.
 */
@Composable
internal fun MealEditor(model: NutritionModel, data: NutritionDay, meal: SavedMeal?, recipe: Boolean, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val language = LocalUiLanguage.current
    val p = nexusPalette()
    var name by remember { mutableStateOf(meal?.name ?: "") }
    var emoji by remember { mutableStateOf(meal?.emoji ?: "") }
    var portions by remember { mutableStateOf(inputNumber(meal?.portions ?: 1.0)) }
    var favorite by remember { mutableStateOf(meal?.favorite ?: false) }
    // A new meal is for the meal closest to now; one saved without a time of day stays without.
    var slot by remember { mutableStateOf(if (meal == null) mealNow() else meal.slot) }
    var instructions by remember { mutableStateOf(meal?.instructions ?: "") }
    var weight by remember { mutableStateOf(meal?.finalWeight?.let { inputFor(it, "g", WEIGHT_OPTIONS) } ?: AmountInput("", WEIGHT_OPTIONS.first())) }
    val items = remember {
        mutableStateListOf<EditItem>().apply { meal?.items?.forEachIndexed { i, item -> itemPick(item, data.foods, language, "i$i").let { (pick, input) -> add(EditItem(i, pick, input, saved = true)) } } }
    }
    var nextKey by remember { mutableStateOf(items.size) }
    var page by remember { mutableStateOf<EditorPage>(EditorPage.Meal) }
    var changed by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<NutritionError?>(null) }
    val savedOff = holdsOff(model, meal)
    val count = parseNum(portions)?.takeIf { it > 0 && it <= 1000 }
    val drafts = items.map { it.pick.mealItem(it.input, it.saved) }
    val finalWeight = weight.stored?.amount.takeIf { recipe }
    val facts = mealFacts(items.map { MealPart(it.pick.exactTotals(it.input) ?: Nutrients(), gramsOf(it.input)) }, count ?: 1.0, finalWeight)
    val weightOk = !recipe || weight.text.isBlank() || finalWeight != null
    val valid = name.isNotBlank() && count != null && weightOk && !facts.implausibleWeight && drafts.isNotEmpty() && drafts.all { it != null }
    val title = stringResource(when (page) { EditorPage.Meal -> if (recipe) (if (meal == null) Res.string.nutrition_recipe_new else Res.string.nutrition_recipe_edit) else if (meal == null) Res.string.nutrition_meal_new else Res.string.nutrition_meal_edit; EditorPage.Add -> if (recipe) Res.string.nutrition_recipe_add_item else Res.string.nutrition_meal_add_item; is EditorPage.Item -> Res.string.nutrition_amount })

    // Back and the X step out of a food first, and never drop changes without asking.
    val close = { if (page != EditorPage.Meal) page = EditorPage.Meal else if (changed) leaving = true else onClose() }
    FullScreenDialog(title, close) {
        Column(Modifier.fillMaxWidth().padding(horizontal = NexusSpace.lg)) {
            when (val at = page) {
                EditorPage.Add -> FoodFlow(model, data, FoodStep.Search, FoodTarget.Item(recipe) { pick, input ->
                    items += EditItem(nextKey++, pick, input, saved = false)
                    changed = true
                    page = EditorPage.Meal
                }, onExit = { page = EditorPage.Meal })
                is EditorPage.Item -> {
                    val index = items.indexOfFirst { it.key == at.key }
                    if (index >= 0) ItemAmount(model, items[index], language) { items[index] = it; changed = true; page = EditorPage.Meal }
                }
                EditorPage.Meal -> StepBody(footer = {
                    error?.let { ErrorLine(errorText(it)) }
                    NxButton(stringResource(Res.string.nutrition_save), modifier = Modifier.heightIn(min = 48.dp), fullWidth = true, enabled = !busy && valid, onClick = {
                        busy = true
                        val draft = MealDraft(
                            name.trim(), emoji.trim().ifEmpty { null }, count!!, favorite, drafts.filterNotNull(),
                            kind = if (recipe) "recipe" else "meal", slot = slot.takeIf { !recipe }, instructions = instructions.trim().ifEmpty { null }, finalWeight = finalWeight,
                        )
                        scope.launch {
                            val r = model.mutateMeals { model.repo.saveMeal(meal?.id, draft) }
                            busy = false
                            if (r == null) onClose() else error = r
                        }
                    })
                }) {
                    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.Bottom) {
                        NxTextField(emoji, { emoji = it.take(8); changed = true }, Modifier.weight(1f), label = stringResource(Res.string.nutrition_foods_emoji))
                        NxTextField(name, { name = it.take(NAME_MAX); changed = true }, Modifier.weight(3f), label = stringResource(Res.string.nutrition_food_name))
                    }
                    if (!recipe) MealChooser(slot) { slot = it; changed = true }
                    NxTextField(
                        portions, { portions = it; changed = true }, Modifier.fillMaxWidth(), label = stringResource(if (recipe) Res.string.nutrition_recipe_servings else Res.string.nutrition_meal_portions),
                        isError = count == null, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    )
                    stringResource(if (recipe) Res.string.nutrition_ingredients else Res.string.nutrition_meal_items).let { Text(it, style = NexusType.cardTitle(it), color = p.text) }
                    if (items.isEmpty()) MutedText(stringResource(if (recipe) Res.string.nutrition_ingredients_empty else Res.string.nutrition_meal_items_empty))
                    else Column {
                        items.forEachIndexed { i, item ->
                            if (i > 0) NxDivider()
                            ItemRow(item, onOpen = { page = EditorPage.Item(item.key) }) { items.remove(item); changed = true }
                        }
                    }
                    if (savedOff || items.map { it.pick }.anyOff()) OffNotice()
                    NxButton(stringResource(if (recipe) Res.string.nutrition_recipe_add_item else Res.string.nutrition_meal_add_item), { page = EditorPage.Add }, variant = NxButtonVariant.Outline, icon = Lucide.Plus, fullWidth = true, enabled = items.size < MAX_ITEMS)
                    if (recipe) AmountField(
                        weight, WEIGHT_OPTIONS, stringResource(Res.string.nutrition_final_weight), placeholder = facts.totalGrams?.takeIf { facts.weightFromParts }?.let { inputNumber(convertAmount(kotlin.math.floor(it + 0.5), "g", weight.option.unit)!!, weight.option.unit) },
                        supportingText = if (facts.implausibleWeight) errorText(NutritionError.ImplausibleWeight) else if (weightOk) stringResource(Res.string.nutrition_final_weight_hint) else null, isError = !weightOk || facts.implausibleWeight,
                    ) { weight = it; changed = true }
                    if (items.isNotEmpty()) MealFactsCard(facts, count ?: 1.0, recipe)
                    if (recipe) NxTextField(
                        instructions, { instructions = it.take(INSTRUCTIONS_MAX); changed = true }, Modifier.fillMaxWidth(), label = stringResource(Res.string.nutrition_instructions),
                        placeholder = stringResource(Res.string.nutrition_instructions_hint), singleLine = false, minLines = 4,
                    )
                    CheckRow(favorite, stringResource(Res.string.nutrition_foods_favorite)) { favorite = it; changed = true }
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
            ValuesLine(item.pick.totals(item.input) ?: Nutrients(), amount = item.input.value?.let { optionAmountText(it, item.input.option) } ?: "–")
        }
        NxIconButton(Lucide.X, stringResource(Res.string.nutrition_meal_remove_item, item.pick.name), onClick = onRemove, tint = p.muted, needsServer = false)
    }
}

/** Changes how much of one food is in the meal. */
@Composable
private fun ColumnScope.ItemAmount(model: NutritionModel, item: EditItem, language: String, onSave: (EditItem) -> Unit) {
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
    StepBody(footer = {
        NxButton(stringResource(Res.string.nutrition_save), { onSave(item.copy(pick = pick, input = input)) }, Modifier.heightIn(min = 48.dp), fullWidth = true, enabled = pick.totals(input) != null, needsServer = false)
    }) {
        PickAmount(pick, input) { input = it }
        if (pick.base?.source == "off") OffNotice()
    }
}

/**
 * Whether a saved meal holds values of Open Food Facts, whose attribution must then be on screen.
 * Its items do not say where they come from, so their foods are asked for until one is from there.
 */
@Composable
internal fun holdsOff(model: NutritionModel, m: SavedMeal?): Boolean {
    var off by remember(m?.id) { mutableStateOf(false) }
    LaunchedEffect(m?.id) {
        for (id in m?.items.orEmpty().mapNotNull { it.baseFoodId }.distinct()) {
            try {
                if (model.repo.baseFood(id).source == "off") { off = true; break }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) { /* one that is gone says nothing about the others */ }
        }
    }
    return off
}

/** The whole recipe to read: its numbers, what goes in and how it is made. [onLog] and [onEdit] only where they lead somewhere. */
@Composable
internal fun RecipeView(model: NutritionModel, m: SavedMeal, onLog: (() -> Unit)? = null, onEdit: (() -> Unit)? = null, onClose: () -> Unit) {
    val p = nexusPalette()
    val language = LocalUiLanguage.current
    // The server's own sums, so the page shows exactly what logging it will add.
    val facts = MealFacts(
        m.exactTotals ?: m.totals, scaleExact(m.exactTotals ?: m.totals, "unit", 1 / (if (m.portions > 0) m.portions else 1.0)), m.per100, m.totalGrams, m.portionGrams,
        weightFromParts = m.finalWeight == null, partsWithoutWeight = m.itemsWithoutWeight,
    )
    val off = holdsOff(model, m)
    FullScreenDialog(stringResource(Res.string.nutrition_kind_recipe), onClose) {
        Column(Modifier.fillMaxWidth().padding(horizontal = NexusSpace.lg)) {
            StepBody(footer = if (onLog == null && onEdit == null) null else ({
                Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    onEdit?.let { NxButton(stringResource(Res.string.nutrition_edit), it, Modifier.weight(1f).heightIn(min = 48.dp), variant = NxButtonVariant.Outline, icon = Lucide.Pencil, needsServer = false) }
                    onLog?.let { NxButton(stringResource(Res.string.nutrition_log), it, Modifier.weight(1f).heightIn(min = 48.dp), icon = Lucide.Plus) }
                }
            })) {
                PickHeader(m.emoji, m.name, listOf(mealDetails(m)))
                MealFactsCard(facts, m.portions, recipe = true)
                stringResource(Res.string.nutrition_ingredients).let { Text(it, style = NexusType.cardTitle(it), color = p.text) }
                Column {
                    m.items.forEachIndexed { i, item ->
                        if (i > 0) NxDivider()
                        Row(Modifier.fillMaxWidth().padding(vertical = NexusSpace.sm), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                            Text(item.emoji ?: "🍽️", style = MaterialTheme.typography.titleMedium)
                            Column(Modifier.weight(1f)) {
                                Text(localizedOr(item.name, item.names, language) ?: item.name, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), color = p.text)
                                ValuesLine(
                                    Nutrients(item.calories, item.protein, item.carbs, item.fat),
                                    amount = amountText(item.amount, item.unit, kindLabel(item.unitKind, localizedOr(item.unitLabel, item.unitLabels, language))),
                                )
                            }
                        }
                    }
                }
                if (off) OffNotice()
                m.instructions?.takeIf { it.isNotBlank() }?.let { text ->
                    stringResource(Res.string.nutrition_instructions).let { Text(it, style = NexusType.cardTitle(it), color = p.text) }
                    Text(text, style = MaterialTheme.typography.bodyLarge, color = p.text)
                }
            }
        }
    }
}
