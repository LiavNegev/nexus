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
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.data.repo.NutritionDay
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
import io.github.liavnegev.nexus.ui.modules.finance.RequestError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import kotlinx.datetime.LocalDate
import org.jetbrains.compose.resources.stringResource

/** Where choosing a food stands. */
internal sealed interface FoodStep {
    data object Search : FoodStep
    data class Amount(val pick: FoodPick) : FoodStep
    data class Portions(val meal: SavedMeal) : FoodStep
    data object Manual : FoodStep
    /** A new own food, started from a barcode nobody knows; continues to its amount once saved. */
    data class NewFood(val barcode: String, val name: String, val lookupFailed: Boolean) : FoodStep
}

/** What happens with the chosen food: it is logged to a meal of the day, or handed to the saved meal being edited. */
internal sealed interface FoodTarget {
    class Log(val meal: String, val onLogged: (meal: String) -> Unit) : FoodTarget
    class Item(val onItem: (FoodPick, AmountInput) -> Unit) : FoodTarget
}

/** Logs a food. [start] opens it on a food or a saved meal that was already chosen. */
@Composable
internal fun AddFoodSheet(model: NutritionModel, data: NutritionDay, meal: String, start: FoodStep = FoodStep.Search, onLogged: (String) -> Unit = {}, onClose: () -> Unit) {
    val prefs = LocalDisplayPrefs.current
    ModalBottomSheet(onDismissRequest = onClose, containerColor = nexusPalette().surface, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().imePadding().padding(horizontal = NexusSpace.lg)) {
            stringResource(Res.string.nutrition_add_to, mealName(meal)).let { Text(it, style = NexusType.pageTitle(it)) }
            // Never log to another day than the person thinks.
            if (data.day != data.today) MutedText(stringResource(Res.string.nutrition_logging_day, DisplayFormat.numericDate(LocalDate.parse(data.day), prefs.dateFormat)))
            FoodFlow(model, data, start, FoodTarget.Log(meal) { onLogged(it); onClose() })
        }
    }
}

/** Search, then the amount (or a saved meal's portions, free values, or a new food). */
@Composable
internal fun ColumnScope.FoodFlow(model: NutritionModel, data: NutritionDay, start: FoodStep, target: FoodTarget) {
    val scope = rememberCoroutineScope()
    var step by remember { mutableStateOf(start) }
    // Both live here, so coming back from a food finds the same results at the same place.
    val search = remember { FoodSearch(scope) { q, offset -> model.repo.search(q, offset) } }
    val list = rememberLazyListState()
    val back = { step = FoodStep.Search }
    when (val s = step) {
        FoodStep.Search -> SearchStep(model, data, search, list, target, onStep = { step = it })
        is FoodStep.Amount -> StepBody { AmountStep(model, s.pick, target, back) }
        is FoodStep.Portions -> StepBody { if (target is FoodTarget.Log) PortionsStep(model, s.meal, target, back) }
        FoodStep.Manual -> StepBody { ManualStep(model, search.query.trim(), target, back) }
        is FoodStep.NewFood -> StepBody {
            BackLink(back)
            Text(stringResource(Res.string.nutrition_foods_new), style = MaterialTheme.typography.titleMedium, color = nexusPalette().text)
            MutedText(stringResource(if (s.lookupFailed) Res.string.nutrition_scan_off_unreachable else Res.string.nutrition_scan_not_found))
            FoodForm(model, null, barcode = s.barcode, name = s.name, saveLabel = stringResource(Res.string.nutrition_save_and_continue), onCancel = back) { food ->
                step = if (food != null) FoodStep.Amount(ownPick(food)) else FoodStep.Search
            }
        }
    }
}

@Composable
internal fun StepBody(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(top = NexusSpace.sm, bottom = NexusSpace.xl), verticalArrangement = Arrangement.spacedBy(NexusSpace.md), content = content)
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
private fun ColumnScope.SearchStep(model: NutritionModel, data: NutritionDay, search: FoodSearch, list: LazyListState, target: FoodTarget, onStep: (FoodStep) -> Unit) {
    val scope = rememberCoroutineScope()
    val language = LocalUiLanguage.current
    val p = nexusPalette()
    var scanning by remember { mutableStateOf(false) }
    var looking by remember { mutableStateOf(false) }
    var lookupError by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<RequestError?>(null) }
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
    fun logOnce(meal: SavedMeal) {
        if (busy || logTarget == null) return
        busy = true
        scope.launch {
            error = model.logMeal(meal, logTarget.meal, 1.0)
            busy = false
            if (error == null) logTarget.onLogged(logTarget.meal)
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
    val meals = model.meals.orEmpty().takeIf { logTarget != null }.orEmpty()
    val recents = remember(data, meals, language) { recentRows(data, meals, language) }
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
                if (pick.base != null || pick.own != null) StarButton(model.isStarred(pick), pick.name, enabled = !busy) { star(pick, it) }
            }
        }
    }
    LazyColumn(Modifier.fillMaxWidth().fillMaxHeight(), state = list, contentPadding = PaddingValues(top = NexusSpace.md, bottom = NexusSpace.xl), verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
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
            if (recents.isNotEmpty()) {
                title("recent") { stringResource(Res.string.nutrition_recents) }
                recents.forEach { r ->
                    when (r) {
                        is RecentRow.Food -> pickRow(listOf(r.pick))
                        is RecentRow.Meal -> item("rm${r.meal.id}") { MealRow(r.meal, busy, { onStep(FoodStep.Portions(r.meal)) }, { logOnce(r.meal) }) }
                    }
                }
            }
            if (meals.isNotEmpty()) {
                title("meals") { stringResource(Res.string.nutrition_meals) }
                items(meals, key = { "meal${it.id}" }) { m -> MealRow(m, busy, { onStep(FoodStep.Portions(m)) }, { logOnce(m) }) }
            }
            if ((favorites + recents.mapNotNull { (it as? RecentRow.Food)?.pick }).anyOff()) item("off2") { OffNotice(Modifier.padding(top = NexusSpace.sm)) }
        }
        item("manual") { NxButton(stringResource(Res.string.nutrition_manual), { onStep(FoodStep.Manual) }, variant = NxButtonVariant.Outline, icon = Lucide.Plus, fullWidth = true, modifier = Modifier.padding(top = NexusSpace.sm)) }
    }
    if (scanning) ScannerDialog({ scanning = false }, ::lookup)
}

/** What a scan leads to: the food's amount, or a new food with what is known filled in. */
internal fun stepFor(r: BarcodeResult, language: String): FoodStep =
    r.hit?.let { FoodStep.Amount(hitPick(it, language)) }
        ?: FoodStep.NewFood(r.barcode, listOfNotNull(r.draft?.name, r.draft?.brand?.takeIf { b -> r.draft.name?.contains(b, ignoreCase = true) != true }).joinToString(" "), r.lookupFailed)

/** A tap on the row chooses the portions; the plus logs one at once. */
@Composable
private fun MealRow(m: SavedMeal, busy: Boolean, onOpen: () -> Unit, onLog: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        MealText(m, Modifier.weight(1f))
        NxIconButton(Lucide.Plus, stringResource(Res.string.nutrition_meal_log_now, m.name), onClick = onLog, tint = nexusPalette().accent, enabled = !busy)
    }
}

@Composable
private fun AmountStep(model: NutritionModel, pick: FoodPick, target: FoodTarget, onBack: () -> Unit) {
    val uri = LocalUriHandler.current
    var input by remember(pick.key) { mutableStateOf(pick.start) }
    var saveFood by remember { mutableStateOf(false) }
    BackLink(onBack)
    PickAmount(pick, input) { input = it }
    pick.base?.let { base ->
        if (base.isTranslated(LocalUiLanguage.current)) MutedText(stringResource(Res.string.nutrition_auto_translated))
        if (base.incomplete) MutedText(stringResource(Res.string.nutrition_incomplete_note))
    }
    FinishStep(model, target, ready = pick.totals(input) != null, before = { if (pick.isFree && target is FoodTarget.Log) CheckRow(saveFood, stringResource(Res.string.nutrition_save_to_mine)) { saveFood = it } }, onItem = { it.onItem(pick, input) }) { shown, meal ->
        model.repo.addEntry(pick.entry(input, shown, meal, saveFood)!!, shown)
    }
    pick.base?.let { base ->
        if (base.source == "off") OffNotice() else MutedText(stringResource(Res.string.nutrition_base_source))
        if (base.sourceUrl.isNotBlank()) NxButton(stringResource(Res.string.nutrition_source_link), { uri.openUri(base.sourceUrl) }, variant = NxButtonVariant.Ghost, icon = Lucide.ExternalLink, needsServer = false)
    }
}

/** How many portions of a saved meal. */
@Composable
private fun PortionsStep(model: NutritionModel, meal: SavedMeal, target: FoodTarget.Log, onBack: () -> Unit) {
    val option = UnitOption("serving", grams = meal.portionGrams)
    var input by remember { mutableStateOf(AmountInput.of(1.0, option)) }
    val value = input.value?.takeIf { it <= 1000 }
    BackLink(onBack)
    MealText(meal)
    AmountField(input, listOf(option), stringResource(Res.string.nutrition_meal_portions_log), supportingText = value?.let { v -> meal.portionGrams?.let { stringResource(Res.string.nutrition_equals, amountText(v * it, "g", null)) } }) { input = it }
    TotalsRow(value?.let { v ->
        val by = if (meal.portions > 0) v / meal.portions else v
        val t = meal.totals
        sumNutrients(listOf(Nutrients(t.calories * by, t.protein * by, t.carbs * by, t.fat * by)))
    })
    FinishStep(model, target, ready = value != null, onItem = {}) { shown, slot -> model.repo.logMeal(meal.id, shown, slot, value!!) }
}

/** The end of every step: which meal and the button that logs, or the one that adds to the saved meal. */
@Composable
private fun FinishStep(
    model: NutritionModel, target: FoodTarget, ready: Boolean, before: @Composable () -> Unit = {},
    onItem: (FoodTarget.Item) -> Unit, log: suspend (shown: String, meal: String) -> NutritionDay,
) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<RequestError?>(null) }
    when (target) {
        is FoodTarget.Item -> { before(); NxButton(stringResource(Res.string.nutrition_meal_add_to), { onItem(target) }, fullWidth = true, enabled = ready, needsServer = false) }
        is FoodTarget.Log -> {
            var meal by remember { mutableStateOf(target.meal) }
            MealChooser(meal) { meal = it }
            before()
            error?.let { ErrorLine(errorText(it)) }
            NxButton(stringResource(Res.string.nutrition_add_to, mealName(meal)), fullWidth = true, enabled = !busy && ready, onClick = {
                busy = true
                scope.launch {
                    val r = model.mutate { shown -> log(shown, meal) }
                    busy = false
                    if (r == null) target.onLogged(meal) else error = r
                }
            })
        }
    }
}

private val BASES = listOf("g", "ml") + UNIT_KINDS

/** What values are for, or what a food is counted by: g or ml ([hundred]: "100 g"), or one unit, slice or serving. */
@Composable
internal fun BasisChooser(selected: String, hundred: Boolean, onSelect: (String) -> Unit) {
    NxSegmented(BASES.map { it to (if (hundred && !isCountUnit(it)) "100 " else "") + optionName(UnitOption(it)) }, selected, onSelect)
}

/** The units of a basis itself. Choosing "slice" starts at one slice, even when a slice has a weight and grams would do. */
internal fun basisOptions(basis: String): List<UnitOption> = if (isCountUnit(basis)) listOf(UnitOption(basis)) else measureOptions(basis)

/** The amount after its options changed: the same unit if it is still there, else a sensible start in the new one. */
internal fun AmountInput.fit(options: List<UnitOption>): AmountInput {
    options.firstOrNull { it.id == option.id }?.let { return copy(option = it) }
    val first = options.first()
    // "2 slices" becomes "2 servings"; 100 g does not become 100 slices.
    return if (first.isCount && option.isCount) copy(option = first) else AmountInput.of(if (first.isCount) 1.0 else 100.0, first)
}

/** The four values and their labels, as typed. */
internal class ValuesState(per: Nutrients?) {
    var cal by mutableStateOf(per?.let { inputNumber(it.calories) } ?: "")
    var pro by mutableStateOf(per?.let { inputNumber(it.protein) } ?: "")
    var carb by mutableStateOf(per?.let { inputNumber(it.carbs) } ?: "")
    var fat by mutableStateOf(per?.let { inputNumber(it.fat) } ?: "")

    /** Null until calories are filled in and every value is a plausible number; empty macros count as 0. */
    fun per(unit: String): Nutrients? {
        fun num(s: String) = if (s.isBlank()) 0.0 else parseNum(s)
        if (cal.isBlank()) return null
        val n = Nutrients(num(cal) ?: return null, num(pro) ?: return null, num(carb) ?: return null, num(fat) ?: return null)
        return n.takeIf { plausiblePer(unit, it) }
    }
}

@Composable
internal fun ValuesFields(v: ValuesState) {
    val gram = stringResource(Res.string.nutrition_grams_short)
    NumberField(v.cal, stringResource(Res.string.nutrition_kcal_unit)) { v.cal = it }
    NumberField(v.pro, stringResource(Res.string.nutrition_macro_protein) + " ($gram)") { v.pro = it }
    NumberField(v.carb, stringResource(Res.string.nutrition_macro_carbs) + " ($gram)") { v.carb = it }
    NumberField(v.fat, stringResource(Res.string.nutrition_macro_fat) + " ($gram)") { v.fat = it }
}

/** The optional weight of one unit. */
@Composable
internal fun UnitWeightField(input: AmountInput, measure: String, counted: Boolean, onChange: (AmountInput) -> Unit) {
    AmountField(
        input, measureOptions(measure), stringResource(Res.string.nutrition_weight_per_unit),
        supportingText = stringResource(if (counted) Res.string.nutrition_weight_per_unit_hint else Res.string.nutrition_weight_per_unit_hint_weighed), isError = !unitWeightOk(input), onChange = onChange,
    )
}

private const val MAX_UNIT_WEIGHT = 20_000.0

/** Empty is fine: the weight is optional. */
internal fun unitWeightOk(input: AmountInput): Boolean = input.text.isBlank() || unitWeightOf(input) != null
internal fun unitWeightOf(input: AmountInput): Double? = input.stored?.amount?.takeIf { it <= MAX_UNIT_WEIGHT }

/** Free entry: values per 100 g or ml, or per unit, slice or serving, and how much was eaten. */
@Composable
private fun ManualStep(model: NutritionModel, initialName: String, target: FoodTarget, onBack: () -> Unit) {
    var name by remember { mutableStateOf(initialName) }
    var basis by remember { mutableStateOf("serving") }
    var weight by remember { mutableStateOf(AmountInput("", UnitOption("g"))) }
    val values = remember { ValuesState(null) }
    var amount by remember { mutableStateOf(AmountInput.of(1.0, UnitOption("serving"))) }
    var saveFood by remember { mutableStateOf(false) }
    val count = isCountUnit(basis)
    val unit = if (count) "unit" else basis
    val unitWeight = if (count) unitWeightOf(weight) else null
    val options = unitOptions(unit, basis.takeIf { count }, null, unitWeight)
    val shown = amount.fit(options)
    val per = values.per(unit)
    val pick = per?.takeIf { name.isNotBlank() && (!count || unitWeightOk(weight)) }
        ?.let { freePick("manual", name.trim(), null, it, unit, shown.value ?: 1.0, unitKind = basis.takeIf { count }, unitWeight = unitWeight) }
    BackLink(onBack)
    NxTextField(name, { name = it.take(NAME_MAX) }, Modifier.fillMaxWidth(), label = stringResource(Res.string.nutrition_food_name))
    Text(stringResource(Res.string.nutrition_values_for), style = NexusType.label, color = nexusPalette().muted)
    BasisChooser(basis, hundred = true) { basis = it; amount = shown.fit(basisOptions(it)) }
    ValuesFields(values)
    if (count) UnitWeightField(weight, "g", counted = true) { weight = it }
    AmountField(shown, options, stringResource(Res.string.nutrition_amount)) { amount = it }
    TotalsRow(pick?.totals(shown))
    FinishStep(
        model, target, ready = pick?.totals(shown) != null,
        before = { if (target is FoodTarget.Log) CheckRow(saveFood, stringResource(Res.string.nutrition_save_to_mine)) { saveFood = it } },
        onItem = { it.onItem(pick!!, shown) },
    ) { day, meal -> model.repo.addEntry(pick!!.entry(shown, day, meal, saveFood)!!, day) }
}

internal const val NAME_MAX = 200

@Composable
internal fun NumberField(value: String, label: String, onChange: (String) -> Unit) {
    NxTextField(value, onChange, singleLine = true, modifier = Modifier.fillMaxWidth(), label = label, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
}
