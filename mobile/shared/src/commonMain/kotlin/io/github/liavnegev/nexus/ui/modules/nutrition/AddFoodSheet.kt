@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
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
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.repo.BarcodeResult
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.NutritionFood
import io.github.liavnegev.nexus.data.repo.SavedMeal
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.PageLoaderMark
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import kotlinx.datetime.LocalDate
import org.jetbrains.compose.resources.stringResource

/** Where choosing a food stands. */
internal sealed interface FoodStep {
    data object Search : FoodStep
    /** [from] is where back leads; null = where the choosing started. */
    data class Amount(val pick: FoodPick, val from: FoodStep? = null) : FoodStep
    /** Name and totals, only for the log. */
    data object Quick : FoodStep
    data object Manual : FoodStep
    /** A new own food, started from a barcode nobody knows; continues to its amount once saved. */
    data class NewFood(val barcode: String, val name: String, val lookupFailed: Boolean) : FoodStep
    data class EditFood(val food: NutritionFood) : FoodStep
}

/** What happens with the chosen food: it is logged to a meal of the day, or handed to the saved meal being edited. */
internal sealed interface FoodTarget {
    class Log(val meal: String, val onLogged: (meal: String) -> Unit) : FoodTarget
    class Item(val recipe: Boolean, val onItem: (FoodPick, AmountInput) -> Unit) : FoodTarget
}

/** Logs a food. [start] opens it on a food or a saved meal that was already chosen. */
@Composable
internal fun AddFoodSheet(
    model: NutritionModel, data: NutritionDay, meal: String, start: FoodStep = FoodStep.Search, onLogged: (String) -> Unit = {},
    onEditMeal: ((SavedMeal) -> Unit)? = null, onClose: () -> Unit,
) {
    ModalBottomSheet(onDismissRequest = onClose, containerColor = nexusPalette().surface, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().imePadding().padding(horizontal = NexusSpace.lg)) {
            FoodFlow(model, data, start, FoodTarget.Log(meal) { onLogged(it); onClose() }, onExit = onClose, onEditMeal = onEditMeal)
        }
    }
}

/** Search, then the amount (or a quick entry, free values, or a new food). [onExit] leaves when it did not start at the search. */
@Composable
internal fun ColumnScope.FoodFlow(model: NutritionModel, data: NutritionDay, start: FoodStep, target: FoodTarget, onExit: () -> Unit, onEditMeal: ((SavedMeal) -> Unit)? = null) {
    val scope = rememberCoroutineScope()
    val prefs = LocalDisplayPrefs.current
    var step by remember { mutableStateOf(start) }
    // These live here, so coming back from a food finds the same results at the same place, and what was typed.
    val search = remember { FoodSearch(scope) { q, offset -> model.repo.search(q, offset, withMeals = target is FoodTarget.Log) } }
    val list = rememberLazyListState()
    val manual = remember { ManualState() }
    val finish = remember { FinishState((target as? FoodTarget.Log)?.meal ?: "") }
    val back = { if (start == FoodStep.Search) step = FoodStep.Search else onExit() }
    // Never log to another day than the person thinks.
    if (target is FoodTarget.Log && data.day != data.today) MutedText(stringResource(Res.string.nutrition_logging_day, DisplayFormat.numericDate(LocalDate.parse(data.day), prefs.dateFormat)))
    when (val s = step) {
        FoodStep.Search -> {
            if (target is FoodTarget.Log) stringResource(Res.string.nutrition_add_to, mealName(finish.slot)).let { Text(it, style = NexusType.pageTitle(it)) }
            SearchStep(model, data, search, list, target, finish.slot, onStep = { step = it })
        }
        is FoodStep.Amount -> AmountStep(model, s.pick, target, finish, onEditMeal, onEditFood = { step = FoodStep.EditFood(it) }) { finish.error = null; s.from?.let { step = it } ?: back() }
        FoodStep.Quick -> QuickStep(model, search.query.trim(), target, finish) { finish.error = null; back() }
        FoodStep.Manual -> ManualStep(manual, search.query.trim(), back) { step = FoodStep.Amount(it, from = FoodStep.Manual) }
        is FoodStep.NewFood -> StepBody {
            BackLink(back)
            Text(stringResource(Res.string.nutrition_foods_new), style = MaterialTheme.typography.titleMedium, color = nexusPalette().text)
            MutedText(stringResource(if (s.lookupFailed) Res.string.nutrition_scan_off_unreachable else Res.string.nutrition_scan_not_found))
            FoodForm(model, null, barcode = s.barcode, name = s.name, saveLabel = stringResource(Res.string.nutrition_save_and_continue), onCancel = back) { food ->
                if (food != null) step = FoodStep.Amount(ownPick(food)) else back()
            }
        }
        is FoodStep.EditFood -> StepBody {
            stringResource(Res.string.nutrition_foods_edit).let { Text(it, style = NexusType.pageTitle(it)) }
            FoodForm(model, s.food, onCancel = { step = FoodStep.Amount(ownPick(s.food)) }) { food -> if (food != null) step = FoodStep.Amount(ownPick(food)) else back() }
        }
    }
}

/** A page of a sheet. [footer] (the main button) stays in view under what scrolls. */
@Composable
internal fun ColumnScope.StepBody(footer: (@Composable ColumnScope.() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(top = NexusSpace.sm, bottom = if (footer != null) NexusSpace.md else NexusSpace.xl),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.md), content = content,
    )
    if (footer != null) {
        NxDivider()
        Column(Modifier.fillMaxWidth().padding(vertical = NexusSpace.md), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm), content = footer)
    }
}

@Composable
internal fun BackLink(onBack: () -> Unit) {
    // Back points to the start edge: right in Hebrew.
    val icon = if (LocalLayoutDirection.current == LayoutDirection.Rtl) Lucide.ChevronRight else Lucide.ChevronLeft
    NxButton(stringResource(Res.string.nutrition_back), onBack, variant = NxButtonVariant.Ghost, icon = icon, needsServer = false)
}

/** The page loader mark, small, with what it waits for. */
@Composable
internal fun BusyMark(label: String, size: androidx.compose.ui.unit.Dp = 40.dp) {
    Box(Modifier.fillMaxWidth().padding(vertical = NexusSpace.lg).semantics { contentDescription = label }, contentAlignment = Alignment.Center) { PageLoaderMark(size) }
}

@Composable
private fun ColumnScope.SearchStep(model: NutritionModel, data: NutritionDay, search: FoodSearch, list: LazyListState, target: FoodTarget, slot: String, onStep: (FoodStep) -> Unit) {
    val scope = rememberCoroutineScope()
    val language = LocalUiLanguage.current
    val p = nexusPalette()
    var scanning by remember { mutableStateOf(false) }
    var looking by remember { mutableStateOf(false) }
    var lookupError by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<NutritionError?>(null) }
    var busy by remember { mutableStateOf(false) }
    val logTarget = target as? FoodTarget.Log

    fun lookup(code: String) {
        scanning = false; lookupError = null; looking = true
        scope.launch {
            try {
                onStep(stepFor(model.repo.barcode(code), language))
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                lookupError = code
            } finally {
                looking = false
            }
        }
    }
    fun star(pick: FoodPick, on: Boolean) {
        if (busy) return
        busy = true
        scope.launch { error = model.star(pick, on); busy = false }
    }
    fun logWhole(pick: FoodPick) {
        if (busy || logTarget == null) return
        busy = true
        scope.launch {
            error = model.log(pick, pick.wholeMeal!!, slot)
            busy = false
            if (error == null) logTarget.onLogged(slot)
        }
    }

    Row(Modifier.padding(top = NexusSpace.sm), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
        NxTextField(
            search.query, { search.type(it.take(100)) }, Modifier.weight(1f), placeholder = stringResource(Res.string.nutrition_search),
            leadingIcon = { Icon(Lucide.Search, null, tint = p.muted, modifier = Modifier.size(18.dp)) },
            trailingIcon = if (search.query.isNotEmpty()) ({ NxIconButton(Lucide.X, stringResource(Res.string.nutrition_clear), onClick = { search.type("") }, tint = p.muted, needsServer = false) }) else null,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        )
        NxIconButton(Lucide.ScanBarcode, stringResource(Res.string.nutrition_scan), onClick = { scanning = true }, enabled = !looking)
    }
    val searching = search.query.isNotBlank()
    val favorites = remember(data, language) { favoritePicks(data, language) }
    val saved = model.meals.orEmpty().takeIf { logTarget != null }.orEmpty()
    // The ones kept for this meal of the day come first.
    val meals = remember(saved, slot) { saved.sortedByDescending { it.slot == slot }.map { mealPick(it) } }
    val recents = remember(data, saved, language) { recentPicks(data, saved, language) }
    val found = remember(search.items, language) { search.items.map { hitPick(it, language) } }

    // The next page is asked for a little before the end comes into view.
    LaunchedEffect(search, list) {
        snapshotFlow { Triple((list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= list.layoutInfo.totalItemsCount - 8, search.items.size, search.loadingMore) }
            .collect { (nearEnd, count, more) -> if (nearEnd && count > 0 && !more) search.more() }
    }
    // Another search starts at the top (the list would otherwise follow the row it had there); coming back from a food keeps the place.
    LaunchedEffect(search, list) { snapshotFlow { search.shown }.drop(1).collect { list.requestScrollToItem(0) } }

    val pickRow: LazyListScope.(List<FoodPick>) -> Unit = { picks ->
        items(picks, key = { it.key }) { pick ->
            Row(Modifier.fillMaxWidth().clickable { onStep(FoodStep.Amount(pick)) }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                FoodText(pick, Modifier.weight(1f))
                // The plus logs one portion at once; the row itself chooses the amount.
                // The whole meal, as on the web. A recipe is rarely eaten whole, so it always asks how much.
                if (pick.meal != null && !pick.meal.isRecipe) NxIconButton(Lucide.Plus, stringResource(Res.string.nutrition_meal_log_now, pick.name), onClick = { logWhole(pick) }, tint = p.accent, enabled = !busy)
                else if (pick.base != null || pick.own != null) StarButton(model.isStarred(pick), pick.name, enabled = !busy) { star(pick, it) }
            }
        }
    }
    LazyColumn(Modifier.fillMaxWidth().fillMaxHeight(), state = list, contentPadding = PaddingValues(top = NexusSpace.md, bottom = NexusSpace.xl), verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
        // Easy to find, and out of the way once something is typed: then it follows the results.
        if (!searching) item("byHand") { ByHandButton(logTarget != null, onStep) }
        if (looking) item("looking") { BusyMark(stringResource(Res.string.nutrition_scan_looking)) }
        lookupError?.let { code ->
            item("lookupError") {
                Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    ErrorLine(stringResource(Res.string.nutrition_scan_failed), onRetry = { lookup(code) })
                    NxButton(stringResource(Res.string.nutrition_foods_new), { onStep(FoodStep.NewFood(code, "", false)) }, variant = NxButtonVariant.Outline, icon = Lucide.Plus)
                }
            }
        }
        error?.let { e -> item("error") { ErrorLine(errorText(e)) } }
        if (searching) {
            if (found.isNotEmpty()) {
                item("count") { MutedText(if (search.total == 1) stringResource(Res.string.nutrition_results_one) else stringResource(Res.string.nutrition_results_many, DisplayFormat.grouped(search.total.toDouble()))) }
                if (found.anyOff()) item("off") { OffNotice() }
            }
            pickRow(found)
            when {
                search.failed -> item("failed") { ErrorLine(stringResource(Res.string.nutrition_search_failed), onRetry = { search.retry() }) }
                search.loadingMore || (search.loading && found.isEmpty()) -> item("loading") { BusyMark(stringResource(Res.string.nutrition_searching)) }
                !search.loading && found.isEmpty() -> item("none") { MutedText(stringResource(Res.string.nutrition_no_results)) }
            }
        } else {
            fun title(key: String, text: @Composable () -> String) = item("h-$key") { text().let { Text(it, style = NexusType.cardTitle(it), color = p.text, modifier = Modifier.padding(top = NexusSpace.sm)) } }
            if (favorites.isEmpty() && recents.isEmpty() && meals.isEmpty()) item("hint") { MutedText(stringResource(Res.string.nutrition_search_hint)) }
            if (favorites.isNotEmpty()) { title("fav") { stringResource(Res.string.nutrition_favorites) }; pickRow(favorites) }
            if (recents.isNotEmpty()) { title("recent") { stringResource(Res.string.nutrition_recents) }; pickRow(recents) }
            if (meals.isNotEmpty()) { title("meals") { stringResource(Res.string.nutrition_meals_and_recipes) }; pickRow(meals) }
            if ((favorites + recents).anyOff()) item("off2") { OffNotice(Modifier.padding(top = NexusSpace.sm)) }
        }
        if (searching) item("byHand2") { ByHandButton(logTarget != null, onStep) }
        if (logTarget != null) item("manual") { NxButton(stringResource(Res.string.nutrition_manual), { onStep(FoodStep.Manual) }, variant = NxButtonVariant.Ghost, icon = Lucide.Plus, fullWidth = true, needsServer = false) }
    }
    if (scanning) ScannerDialog({ scanning = false }, ::lookup)
}

/** Something without searching: a one-time entry for the log, or a typed food for a saved meal. */
@Composable
private fun ByHandButton(log: Boolean, onStep: (FoodStep) -> Unit) = NxButton(
    stringResource(if (log) Res.string.nutrition_quick_entry else Res.string.nutrition_manual_item), { onStep(if (log) FoodStep.Quick else FoodStep.Manual) },
    Modifier.heightIn(min = 48.dp), variant = NxButtonVariant.Outline, icon = Lucide.PencilLine, fullWidth = true, needsServer = false,
)

/** What a scan leads to: the food's amount, or a new food with what is known filled in. */
internal fun stepFor(r: BarcodeResult, language: String): FoodStep =
    r.hit?.let { FoodStep.Amount(hitPick(it, language)) }
        ?: FoodStep.NewFood(r.barcode, listOfNotNull(r.draft?.name, r.draft?.brand?.takeIf { b -> r.draft.name?.contains(b, ignoreCase = true) != true }).joinToString(" "), r.lookupFailed)

/** How much of a food; for one from a list also what it is, and the way to change it. */
@Composable
private fun ColumnScope.AmountStep(model: NutritionModel, pick: FoodPick, target: FoodTarget, finish: FinishState, onEditMeal: ((SavedMeal) -> Unit)?, onEditFood: (NutritionFood) -> Unit, onBack: () -> Unit) {
    val uri = LocalUriHandler.current
    var input by remember(pick.key) { mutableStateOf(pick.start) }
    var saveFood by remember { mutableStateOf(false) }
    var viewing by remember { mutableStateOf(false) }
    val edit: (() -> Unit)? = when {
        target !is FoodTarget.Log -> null
        pick.own != null -> ({ onEditFood(pick.own) })
        pick.meal != null && onEditMeal != null -> ({ onEditMeal(pick.meal) })
        else -> null
    }
    val action: (@Composable () -> Unit)? = when {
        edit != null -> ({ NxButton(stringResource(Res.string.nutrition_edit), edit, variant = NxButtonVariant.Outline, icon = Lucide.Pencil, needsServer = false) })
        pick.meal?.isRecipe == true -> ({ NxButton(stringResource(Res.string.nutrition_view_recipe), { viewing = true }, variant = NxButtonVariant.Outline, needsServer = false) })
        else -> null
    }
    StepBody(footer = {
        FinishButton(target, finish, ready = pick.totals(input) != null, onItem = { it.onItem(pick, input) }) { model.log(pick, input, finish.slot, saveFood) }
    }) {
        PickAmount(pick, input, onBack, action) { input = it }
        if (target is FoodTarget.Log) {
            MealChooser(finish.slot) { finish.slot = it }
            if (pick.isFree) CheckRow(saveFood, stringResource(Res.string.nutrition_save_to_mine)) { saveFood = it }
        }
        if (holdsOff(model, pick.meal)) OffNotice()
        pick.base?.let { base ->
            if (base.isTranslated(LocalUiLanguage.current)) MutedText(stringResource(Res.string.nutrition_auto_translated))
            if (base.incomplete) MutedText(stringResource(Res.string.nutrition_incomplete_note))
            if (base.source == "off") OffNotice() else MutedText(stringResource(Res.string.nutrition_base_source))
            if (base.sourceUrl.isNotBlank()) NxButton(stringResource(Res.string.nutrition_source_link), { uri.openUri(base.sourceUrl) }, variant = NxButtonVariant.Ghost, icon = Lucide.ExternalLink, needsServer = false)
        }
    }
    if (viewing) pick.meal?.let { RecipeView(model, it, onClose = { viewing = false }) }
}

/** The meal of the day chosen so far, and how logging to it went. */
internal class FinishState(slot: String) {
    var slot by mutableStateOf(slot)
    var busy by mutableStateOf(false)
    var error by mutableStateOf<NutritionError?>(null)
}

/** The end of every step: the button that logs, or the one that adds to the saved meal. */
@Composable
private fun FinishButton(target: FoodTarget, finish: FinishState, ready: Boolean, onItem: (FoodTarget.Item) -> Unit = {}, log: suspend () -> NutritionError?) {
    val scope = rememberCoroutineScope()
    val tall = Modifier.heightIn(min = 48.dp)
    when (target) {
        is FoodTarget.Item -> NxButton(stringResource(if (target.recipe) Res.string.nutrition_recipe_add_to else Res.string.nutrition_meal_add_to), { onItem(target) }, tall, fullWidth = true, enabled = ready, needsServer = false)
        is FoodTarget.Log -> {
            finish.error?.let { ErrorLine(errorText(it)) }
            NxButton(stringResource(Res.string.nutrition_add_to, mealName(finish.slot)), modifier = tall, fullWidth = true, enabled = !finish.busy && ready, onClick = {
                finish.busy = true
                scope.launch {
                    finish.error = log()
                    finish.busy = false
                    if (finish.error == null) target.onLogged(finish.slot)
                }
            })
        }
    }
}

/** A one-time entry: a name and what it adds up to. It goes to the log and nowhere else. */
@Composable
private fun ColumnScope.QuickStep(model: NutritionModel, initialName: String, target: FoodTarget, finish: FinishState, onBack: () -> Unit) {
    var name by remember { mutableStateOf(initialName) }
    val values = remember { ValuesState(null) }
    val pick = quickPick(name, values)
    StepBody(footer = { FinishButton(target, finish, ready = pick != null) { model.log(pick!!, pick.start, finish.slot) } }) {
        PickHeader("✏️", stringResource(Res.string.nutrition_quick_entry), listOf(stringResource(Res.string.nutrition_quick_entry_hint)), onBack)
        NxTextField(name, { name = it.take(NAME_MAX) }, Modifier.fillMaxWidth(), label = stringResource(Res.string.nutrition_quick_name))
        ValuesFields(values, "unit")
        MealChooser(finish.slot) { finish.slot = it }
    }
}

/** One unit whose values are the totals; null until there is a name and calories. */
internal fun quickPick(name: String, values: ValuesState): FoodPick? =
    values.per("unit")?.takeIf { name.isNotBlank() }?.let { freePick("quick", name.trim(), null, it, "unit", 1.0) }

/** What values are for, or what a food is counted by. */
@Composable
internal fun BasisFields(state: FoodValuesState) {
    val p = nexusPalette()
    var asking by remember { mutableStateOf<String?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Text(stringResource(Res.string.nutrition_values_for), style = NexusType.label, color = p.muted)
        ChoiceRow(
            listOf("g" to stringResource(Res.string.nutrition_per100_g), "ml" to stringResource(Res.string.nutrition_per100_ml), "unit" to stringResource(Res.string.nutrition_per_unit)), state.unit,
        ) { to -> if (to != state.unit) { if (state.needsWeight(to)) asking = to else state.switchTo(to) } }
    }
    if (state.counted) UnitNameFields(state)
    ValuesFields(state.values, state.unit)
    AmountField(
        state.weight, measureOptions(state.measure), stringResource(Res.string.nutrition_weight_per_unit),
        supportingText = stringResource(if (state.counted) Res.string.nutrition_weight_per_unit_hint else Res.string.nutrition_weight_per_unit_hint_weighed), isError = !unitWeightOk(state.weight),
    ) { state.weightInput = it }
    // A weighed food can also be counted: then one of it has a name too.
    if (!state.counted && state.unitWeight != null) UnitNameFields(state)
    asking?.let { to -> WeightDialog(state, to) { asking = null } }
}

/** What one unit is: a slice, a serving, or a name of its own. */
@Composable
private fun UnitNameFields(state: FoodValuesState) {
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Text(stringResource(Res.string.nutrition_one_unit_is), style = NexusType.label, color = nexusPalette().muted)
        ChoiceRow(UNIT_KINDS.map { it to optionName(UnitOption(it)) }, state.kind ?: "unit") { state.kind = it }
    }
    if (state.counted && (state.kind ?: "unit") == "unit") NxTextField(state.label, { state.label = it.take(30) }, Modifier.fillMaxWidth(), label = stringResource(Res.string.nutrition_foods_unit_label), placeholder = stringResource(Res.string.nutrition_foods_unit_label_placeholder))
}

/** Asks what one unit weighs before numbers are converted; without an answer everything stays as it is. */
@Composable
private fun WeightDialog(state: FoodValuesState, to: String, onClose: () -> Unit) {
    val measure = if (to == "ml" || state.unit == "ml") "ml" else "g"
    var weight by remember { mutableStateOf(AmountInput("", UnitOption(measure))) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { stringResource(Res.string.nutrition_weight_ask_title).let { Text(it, style = NexusType.cardTitle(it)) } },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                MutedText(stringResource(Res.string.nutrition_weight_ask_body))
                AmountField(weight, measureOptions(measure), stringResource(Res.string.nutrition_weight_of_unit), isError = !unitWeightOk(weight)) { weight = it }
            }
        },
        confirmButton = { NxButton(stringResource(Res.string.nutrition_convert), { state.weightInput = weight; state.switchTo(to); onClose() }, enabled = unitWeightOf(weight) != null, needsServer = false) },
        dismissButton = { NxButton(stringResource(Res.string.nutrition_cancel), onClose, variant = NxButtonVariant.Ghost, needsServer = false) },
        containerColor = nexusPalette().surface,
    )
}

/** The amount after its options changed: the same unit if it is still there, else a sensible start in the new one. */
internal fun AmountInput.fit(options: List<UnitOption>): AmountInput {
    options.firstOrNull { it.id == option.id }?.let { return copy(option = it) }
    val first = options.first()
    // "2 slices" becomes "2 servings"; 100 g does not become 100 slices.
    return if (first.isCount && option.isCount) copy(option = first) else AmountInput.of(if (first.isCount) 1.0 else 100.0, first)
}

/** Calories and macros, two in a row so the four stay in view together. */
@Composable
internal fun ValuesFields(v: ValuesState, unit: String) {
    val gram = stringResource(Res.string.nutrition_grams_short)
    @Composable fun field(f: ValueField, label: String, modifier: Modifier) =
        NxTextField(f.text, { f.type(it) }, modifier, label = label, isError = f.number == null, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.Bottom) {
            field(v.calories, stringResource(Res.string.nutrition_kcal_unit), Modifier.weight(1f))
            field(v.protein, stringResource(Res.string.nutrition_macro_protein) + " ($gram)", Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.Bottom) {
            field(v.carbs, stringResource(Res.string.nutrition_macro_carbs) + " ($gram)", Modifier.weight(1f))
            field(v.fat, stringResource(Res.string.nutrition_macro_fat) + " ($gram)", Modifier.weight(1f))
        }
        if (v.implausible(unit)) Text(stringResource(if (unit == "unit") Res.string.nutrition_implausible_unit else Res.string.nutrition_implausible_100), style = MaterialTheme.typography.bodySmall, color = nexusPalette().danger)
    }
}

/** What was typed by hand; kept while its amount is being chosen, so back finds it again. */
internal class ManualState {
    /** Null until typed: then the search text stands. */
    var name by mutableStateOf<String?>(null)
    val food = FoodValuesState()

    fun pick(initialName: String): FoodPick? {
        val name = (name ?: initialName).trim().ifEmpty { return null }
        if (!unitWeightOk(food.weight)) return null
        val start = if (food.counted) 1.0 else 100.0
        return freePick("manual", name, null, food.per ?: return null, food.unit, start, unitKind = food.sentKind, unitLabel = food.sentLabel, unitWeight = food.unitWeight)
    }
}

/** A food typed by hand: a name and values, then its amount like any other food. */
@Composable
private fun ColumnScope.ManualStep(state: ManualState, initialName: String, onBack: () -> Unit, onNext: (FoodPick) -> Unit) {
    val pick = state.pick(initialName)
    StepBody(footer = { NxButton(stringResource(Res.string.nutrition_continue), { onNext(pick!!) }, Modifier.heightIn(min = 48.dp), fullWidth = true, enabled = pick != null, needsServer = false) }) {
        PickHeader("✏️", stringResource(Res.string.nutrition_manual), emptyList(), onBack)
        NxTextField(state.name ?: initialName, { state.name = it.take(NAME_MAX) }, Modifier.fillMaxWidth(), label = stringResource(Res.string.nutrition_food_name))
        BasisFields(state.food)
    }
}

internal const val NAME_MAX = 200
