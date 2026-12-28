@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SnackbarHostState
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.repo.Goals
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.NutritionEntry
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import io.github.liavnegev.nexus.ui.modules.finance.addDays
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.datetime.LocalDate
import org.jetbrains.compose.resources.stringResource

@Composable
internal fun errorText(e: NutritionError) =
    stringResource(when (e) { NutritionError.Network -> Res.string.nutrition_err_network; NutritionError.ImplausibleWeight -> Res.string.nutrition_err_implausible_weight; NutritionError.Failed -> Res.string.nutrition_err_failed })

private val WD_LONG = listOf(Res.string.nutrition_wd_long_0, Res.string.nutrition_wd_long_1, Res.string.nutrition_wd_long_2, Res.string.nutrition_wd_long_3, Res.string.nutrition_wd_long_4, Res.string.nutrition_wd_long_5, Res.string.nutrition_wd_long_6)
internal val WD_SHORT = listOf(Res.string.nutrition_wd_short_0, Res.string.nutrition_wd_short_1, Res.string.nutrition_wd_short_2, Res.string.nutrition_wd_short_3, Res.string.nutrition_wd_short_4, Res.string.nutrition_wd_short_5, Res.string.nutrition_wd_short_6)

/** Sunday = 0. */
internal fun weekdayIndex(day: String) = LocalDate.parse(day).dayOfWeek.ordinal.let { (it + 1) % 7 }

@Composable
internal fun DayTab(model: NutritionModel, data: NutritionDay, snackbar: SnackbarHostState, onSetGoals: () -> Unit) {
    var adding by remember { mutableStateOf<String?>(null) }
    var editing by remember { mutableStateOf<NutritionEntry?>(null) }
    val day = model.day ?: data.day
    val today = data.today
    LazyColumn(contentPadding = androidx.compose.foundation.layout.PaddingValues(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        item { DayNav(day, today) { model.load(it) } }
        item { Summary(data.day == today, data.totals, data.goals, if (model.readOnly) null else onSetGoals, model.loading) }
        items(MEALS.size) { i ->
            val meal = MEALS[i]
            val entries = data.entries.filter { it.meal == meal }
            NxCard(spacing = NexusSpace.sm) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
                        Text(mealName(meal), style = NexusType.cardTitle(mealName(meal)))
                        if (entries.isNotEmpty()) Text(kcalText(kotlin.math.floor(entries.sumOf { it.calories } + 0.5)), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted)
                    }
                    // The web's small "+" on each meal card.
                    if (!model.readOnly) NxIconButton(Lucide.Plus, stringResource(Res.string.nutrition_add) + " " + mealName(meal), onClick = { adding = meal }, modifier = Modifier.offset(x = 8.dp))
                }
                if (entries.isEmpty()) MutedText(stringResource(Res.string.nutrition_meal_empty))
                entries.forEachIndexed { idx, e ->
                    if (idx > 0) NxDivider()
                    EntryRow(e) { editing = e }
                }
            }
        }
    }
    adding?.let { AddFoodSheet(model, data, it, onClose = { adding = null }) }
    editing?.let { EntrySheet(model, data, it) { editing = null } }
}

@Composable
private fun DayNav(day: String, today: String, onChange: (String) -> Unit) {
    val prefs = LocalDisplayPrefs.current
    val label = when (day) {
        today -> stringResource(Res.string.nutrition_today)
        addDays(today, -1) -> stringResource(Res.string.nutrition_yesterday)
        else -> stringResource(WD_LONG[weekdayIndex(day)]) + " " + DisplayFormat.numericDate(LocalDate.parse(day), prefs.dateFormat)
    }
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            // Previous points to the start edge, next to the end edge; the kit mirrors both in RTL.
            NxIconButton(Lucide.ChevronLeft, stringResource(Res.string.nutrition_previous_day), onClick = { onChange(addDays(day, -1)) }, mirrorInRtl = true)
            Text(label, style = NexusType.cardTitle(label))
            NxIconButton(Lucide.ChevronRight, stringResource(Res.string.nutrition_next_day), onClick = { onChange(addDays(day, 1)) }, enabled = day < today, mirrorInRtl = true)
        }
        if (day != today) NxButton(stringResource(Res.string.nutrition_back_to_today), { onChange(today) }, variant = NxButtonVariant.Ghost, modifier = Modifier.align(Alignment.CenterHorizontally))
    }
}

@Composable
internal fun ProgressBar(fraction: Float, color: Color, height: Int = 6, alpha: Float = 1f) {
    Box(Modifier.fillMaxWidth().height(height.dp).clip(RoundedCornerShape(50)).background(nexusPalette().surface2)) {
        Box(Modifier.fillMaxHeight().fillMaxWidth(fraction.coerceIn(0f, 1f)).clip(RoundedCornerShape(50)).background(color.copy(alpha = alpha)))
    }
}

@Composable
internal fun macroColor(key: String): Color {
    val p = nexusPalette()
    return when (key) { "protein" -> p.protein; "carbs" -> p.carbs; else -> p.fat }
}

@Composable
private fun Summary(isToday: Boolean, totals: Nutrients, goals: Goals?, onSetGoals: (() -> Unit)?, dimmed: Boolean) {
    val palette = nexusPalette()
    val goal = goals?.calories
    val left = goal?.let { it - totals.calories }
    NxCard {
        // The goal button drops under the figure when the two do not fit side by side.
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalArrangement = Arrangement.spacedBy(NexusSpace.sm), itemVerticalAlignment = Alignment.Bottom) {
            Column {
                Text(stringResource(if (isToday) Res.string.nutrition_eaten else Res.string.nutrition_eaten_that_day), style = NexusType.label, color = nexusPalette().muted)
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
                    Text(displayNumber(totals.calories), style = NexusType.kpi)
                    Text(if (goal != null) stringResource(Res.string.nutrition_of_goal, displayNumber(goal)) else stringResource(Res.string.nutrition_kcal_unit), style = MaterialTheme.typography.bodyMedium, color = nexusPalette().muted)
                }
            }
            if (left != null) {
                Text(
                    if (left >= 0) stringResource(Res.string.nutrition_left, displayNumber(left)) else stringResource(Res.string.nutrition_over, displayNumber(-left)),
                    style = MaterialTheme.typography.labelLarge.merge(NexusNumbers), color = if (left < 0) palette.danger else nexusPalette().muted,
                )
            } else if (onSetGoals != null) NxButton(stringResource(Res.string.nutrition_goals_set), onSetGoals, variant = NxButtonVariant.Outline)
        }
        if (goal != null && goal > 0) ProgressBar((totals.calories / goal).toFloat(), if (left != null && left < 0) palette.danger else palette.muted, height = 10)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.lg)) {
            listOf("protein" to totals.protein, "carbs" to totals.carbs, "fat" to totals.fat).forEach { (key, value) ->
                val target = when (key) { "protein" -> goals?.protein; "carbs" -> goals?.carbs; else -> goals?.fat }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
                    Text(stringResource(when (key) { "protein" -> Res.string.nutrition_macro_protein; "carbs" -> Res.string.nutrition_macro_carbs; else -> Res.string.nutrition_macro_fat }), style = NexusType.label, color = macroColor(key))
                    Text(
                        "\u2066" + displayNumber(value) + (if (target != null) " / " + displayNumber(target) else "") + "\u2069 " + stringResource(Res.string.nutrition_grams_short),
                        style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted, maxLines = 1,
                    )
                    ProgressBar(if (target != null && target > 0) (value / target).toFloat() else if (value > 0) 1f else 0f, macroColor(key), alpha = if (target != null) 1f else 0.35f)
                }
            }
        }
    }
    if (dimmed) Box {}
}

@Composable
private fun EntryRow(e: NutritionEntry, onOpen: () -> Unit) {
    // A base food's name and serving follow the app's language; other entries show what was stored.
    val language = LocalUiLanguage.current
    val name = localizedOr(e.name, e.names, language) ?: e.name
    val unitLabel = kindLabel(e.unitKind, localizedOr(e.unitLabel, e.unitLabels, language))
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(vertical = NexusSpace.sm), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(e.emoji ?: "🍽️", style = MaterialTheme.typography.titleMedium)
        Column(Modifier.weight(1f)) {
            // The calories share the name's line, so the values under it have the whole width.
            Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                Text(name, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).alignByBaseline())
                Text(kcalText(kotlin.math.floor(e.calories + 0.5)), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers).copy(fontWeight = FontWeight.SemiBold), modifier = Modifier.alignByBaseline())
            }
            ValuesLine(Nutrients(e.calories, e.protein, e.carbs, e.fat), amount = amountText(e.amount, e.unit, unitLabel), calories = false)
        }
    }
}

/** The four meals side by side; null = none chosen. */
@Composable
internal fun MealChooser(value: String?, onChange: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Text(stringResource(Res.string.nutrition_meal), style = NexusType.label, color = nexusPalette().muted)
        ChoiceRow(MEALS.map { it to mealName(it) }, value, onSelect = onChange)
    }
}

/** A logged entry: first what it adds up to, then, one tap further, its amount and meal to change. */
@Composable
private fun EntrySheet(model: NutritionModel, data: NutritionDay, entry: NutritionEntry, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val language = LocalUiLanguage.current
    val own = data.foods.firstOrNull { it.id == entry.foodId }
    // A base food's other servings: at hand when the food is starred or recent, else asked for.
    var base by remember { mutableStateOf(entry.baseFoodId?.let { id -> data.favorites.firstOrNull { it.id == id } ?: data.recent.firstNotNullOfOrNull { r -> r.base?.takeIf { it.id == id } } }) }
    LaunchedEffect(Unit) {
        val id = entry.baseFoodId
        if (id == null || base != null) return@LaunchedEffect
        try { base = model.repo.baseFood(id) } catch (e: CancellationException) { throw e } catch (_: Exception) { /* the entry's own units still work */ }
    }
    val pick = entryPick(entry, own, base, language)
    var amount by remember { mutableStateOf(pick.start) }
    val input = amount.copy(option = pick.options.firstOrNull { it.id == amount.option.id } ?: amount.option)
    var changing by remember { mutableStateOf(false) }
    var meal by remember { mutableStateOf(entry.meal) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<NutritionError?>(null) }
    var confirm by remember { mutableStateOf(false) }
    val change = entryChange(entry, input)
    fun run(block: suspend (String) -> NutritionDay) {
        busy = true
        scope.launch {
            val r = model.mutate(block)
            busy = false
            if (r == null) onClose() else error = r
        }
    }
    ModalBottomSheet(onDismissRequest = onClose, containerColor = nexusPalette().surface, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().imePadding().padding(horizontal = NexusSpace.lg)) {
            val tall = Modifier.heightIn(min = 48.dp)
            if (changing) StepBody(footer = {
                error?.let { ErrorLine(errorText(it)) }
                NxButton(stringResource(Res.string.nutrition_save), { run { model.repo.updateEntry(entry.id, change!!.amount, meal, it, change.unit, change.servingKey) } }, tall, fullWidth = true, enabled = !busy && change != null)
            }) {
                PickAmount(pick, input, onBack = { changing = false; error = null; amount = pick.start; meal = entry.meal }) { amount = it }
                MealChooser(meal) { meal = it }
                if (base?.source == "off") OffNotice()
            } else StepBody(footer = if (model.readOnly) null else ({
                error?.let { ErrorLine(errorText(it)) }
                NxButton(stringResource(Res.string.nutrition_edit), { changing = true; confirm = false; error = null }, tall, icon = Lucide.Pencil, fullWidth = true)
                NxButton(
                    stringResource(if (confirm) Res.string.nutrition_confirm_delete else Res.string.nutrition_delete),
                    { if (confirm) run { model.repo.deleteEntry(entry.id, it) } else confirm = true },
                    tall, variant = if (confirm) NxButtonVariant.Danger else NxButtonVariant.Ghost, enabled = !busy, icon = Lucide.Trash2, fullWidth = true,
                )
            })) {
                val unitLabel = kindLabel(entry.unitKind, localizedOr(entry.unitLabel, entry.unitLabels, language))
                PickHeader(pick.emoji, pick.name, listOf(mealName(entry.meal) + "\u00A0· " + amountText(entry.amount, entry.unit, unitLabel)))
                TotalsCard(sumNutrients(listOf(Nutrients(entry.calories, entry.protein, entry.carbs, entry.fat))))
                if (base?.source == "off") OffNotice()
            }
        }
    }
}

@Composable
internal fun GoalsDialog(model: NutritionModel, data: NutritionDay, snackbar: SnackbarHostState, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val g = data.goals
    fun init(v: Double?) = v?.takeIf { it > 0 }?.let { plainNumber(it) } ?: ""
    var cal by remember { mutableStateOf(init(g?.calories)) }
    var pro by remember { mutableStateOf(init(g?.protein)) }
    var carb by remember { mutableStateOf(init(g?.carbs)) }
    var fat by remember { mutableStateOf(init(g?.fat)) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<NutritionError?>(null) }
    val fromMacros = caloriesFromMacros(parseNum(pro) ?: 0.0, parseNum(carb) ?: 0.0, parseNum(fat) ?: 0.0)
    fun parsed(s: String): Double? = if (s.isBlank()) null else parseNum(s)?.let { Math.round(it).toDouble() }
    val gram = stringResource(Res.string.nutrition_grams_short)
    @Composable fun field(value: String, label: String, set: (String) -> Unit) = NxTextField(
        value, { set(it.filter { c -> c.isDigit() }) }, singleLine = true, label = label, modifier = Modifier.fillMaxWidth(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
    )
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(Res.string.nutrition_goals_title), style = NexusType.cardTitle(stringResource(Res.string.nutrition_goals_title))) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                Text(stringResource(Res.string.nutrition_goals_hint), style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted)
                field(cal, stringResource(Res.string.nutrition_goals_calories)) { cal = it }
                field(pro, stringResource(Res.string.nutrition_macro_protein) + " ($gram)") { pro = it }
                field(carb, stringResource(Res.string.nutrition_macro_carbs) + " ($gram)") { carb = it }
                field(fat, stringResource(Res.string.nutrition_macro_fat) + " ($gram)") { fat = it }
                if (cal.isEmpty() && fromMacros > 0) NxButton(stringResource(Res.string.nutrition_goals_use_macros, fromMacros.toString()), { cal = fromMacros.toString() }, variant = NxButtonVariant.Ghost)
                error?.let { Text(errorText(it), color = nexusPalette().danger) }
            }
        },
        confirmButton = {
            NxButton(stringResource(Res.string.nutrition_save), enabled = !busy, onClick = {
                busy = true
                scope.launch {
                    val r = model.mutate { model.repo.setGoals(Goals(parsed(cal), parsed(pro), parsed(carb), parsed(fat)), it) }
                    busy = false
                    if (r == null) onClose() else error = r
                }
            })
        },
        dismissButton = { NxButton(stringResource(Res.string.nutrition_cancel), onClose, variant = NxButtonVariant.Ghost) },
        containerColor = nexusPalette().surface,
    )
}
