@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.repo.Goals
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.NutritionEntry
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.NexusCard
import io.github.liavnegev.nexus.ui.modules.finance.RequestError
import io.github.liavnegev.nexus.ui.modules.finance.addDays
import kotlinx.coroutines.launch
import kotlinx.datetime.LocalDate
import org.jetbrains.compose.resources.stringResource

@Composable
internal fun errorText(e: RequestError) =
    stringResource(if (e == RequestError.Network) Res.string.nutrition_err_network else Res.string.nutrition_err_failed)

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
            NexusCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
                        Text(mealName(meal), style = MaterialTheme.typography.titleMedium)
                        if (entries.isNotEmpty()) Text(kcalText(kotlin.math.floor(entries.sumOf { it.calories } + 0.5)), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (!model.readOnly) TextButton(onClick = { adding = meal }) { Text(stringResource(Res.string.nutrition_add)) }
                }
                if (entries.isEmpty()) Text(stringResource(Res.string.nutrition_meal_empty), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                entries.forEachIndexed { idx, e ->
                    if (idx > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    EntryRow(e) { if (!model.readOnly) editing = e }
                }
            }
        }
    }
    adding?.let { AddFoodSheet(model, data, it) { adding = null } }
    editing?.let { EntryDialog(model, it) { editing = null } }
}

@Composable
private fun DayNav(day: String, today: String, onChange: (String) -> Unit) {
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val prefs = LocalDisplayPrefs.current
    val label = when (day) {
        today -> stringResource(Res.string.nutrition_today)
        addDays(today, -1) -> stringResource(Res.string.nutrition_yesterday)
        else -> stringResource(WD_LONG[weekdayIndex(day)]) + " " + DisplayFormat.numericDate(LocalDate.parse(day), prefs.dateFormat)
    }
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            OutlinedButton(onClick = { onChange(addDays(day, -1)) }) { Text(if (rtl) "›" else "‹") }
            Text(label, style = MaterialTheme.typography.titleMedium)
            OutlinedButton(enabled = day < today, onClick = { onChange(addDays(day, 1)) }) { Text(if (rtl) "‹" else "›") }
        }
        if (day != today) TextButton(onClick = { onChange(today) }, modifier = Modifier.align(Alignment.CenterHorizontally)) { Text(stringResource(Res.string.nutrition_back_to_today)) }
    }
}

@Composable
internal fun ProgressBar(fraction: Float, color: Color, height: Int = 6, alpha: Float = 1f) {
    Box(Modifier.fillMaxWidth().height(height.dp).clip(RoundedCornerShape(50)).background(MaterialTheme.colorScheme.surfaceVariant)) {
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
    NexusCard {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Bottom) {
            Column {
                Text(stringResource(if (isToday) Res.string.nutrition_eaten else Res.string.nutrition_eaten_that_day), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
                    Text(displayNumber(totals.calories), style = MaterialTheme.typography.headlineMedium.merge(NexusNumbers))
                    Text(if (goal != null) stringResource(Res.string.nutrition_of_goal, displayNumber(goal)) else stringResource(Res.string.nutrition_kcal_unit), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (left != null) {
                Text(
                    if (left >= 0) stringResource(Res.string.nutrition_left, displayNumber(left)) else stringResource(Res.string.nutrition_over, displayNumber(-left)),
                    style = MaterialTheme.typography.labelLarge.merge(NexusNumbers), color = if (left < 0) palette.danger else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else if (onSetGoals != null) TextButton(onClick = onSetGoals) { Text(stringResource(Res.string.nutrition_goals_set)) }
        }
        if (goal != null && goal > 0) ProgressBar((totals.calories / goal).toFloat(), if (left != null && left < 0) palette.danger else palette.muted, height = 10)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.lg)) {
            listOf("protein" to totals.protein, "carbs" to totals.carbs, "fat" to totals.fat).forEach { (key, value) ->
                val target = when (key) { "protein" -> goals?.protein; "carbs" -> goals?.carbs; else -> goals?.fat }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
                    Text(stringResource(when (key) { "protein" -> Res.string.nutrition_macro_protein; "carbs" -> Res.string.nutrition_macro_carbs; else -> Res.string.nutrition_macro_fat }), style = MaterialTheme.typography.labelLarge)
                    Text(
                        "\u2066" + displayNumber(value) + (if (target != null) " / " + displayNumber(target) else "") + "\u2069 " + stringResource(Res.string.nutrition_grams_short),
                        style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1,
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
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(vertical = NexusSpace.sm), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(e.emoji ?: "🍽️", style = MaterialTheme.typography.titleMedium)
        Column(Modifier.weight(1f)) {
            Text(e.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(amountText(e.amount, e.unit, e.unitLabel) + " · " + macroLine(e.protein, e.carbs, e.fat), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Text(kcalText(kotlin.math.floor(e.calories + 0.5)), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers))
    }
}

/** Four meals as chips. */
@Composable
internal fun MealChooser(value: String, onChange: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
        Text(stringResource(Res.string.nutrition_meal), style = MaterialTheme.typography.labelLarge)
        androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            MEALS.forEach { m -> FilterChip(value == m, { onChange(m) }, label = { Text(mealName(m)) }) }
        }
    }
}

@Composable
private fun EntryDialog(model: NutritionModel, entry: NutritionEntry, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var amount by remember { mutableStateOf(plainNumber(entry.amount)) }
    var meal by remember { mutableStateOf(entry.meal) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<RequestError?>(null) }
    var confirm by remember { mutableStateOf(false) }
    val value = parseNum(amount)
    fun run(block: suspend (String) -> NutritionDay) {
        busy = true
        scope.launch {
            val r = model.mutate(block)
            busy = false
            if (r == null) onClose() else error = r
        }
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text((entry.emoji ?: "🍽️") + " " + entry.name) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                OutlinedTextField(
                    amount, { amount = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    label = { Text(stringResource(Res.string.nutrition_amount_in, unitName(entry.unit, entry.unitLabel))) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
                MealChooser(meal) { meal = it }
                error?.let { Text(errorText(it), color = MaterialTheme.colorScheme.error) }
                TextButton(enabled = !busy, onClick = { if (confirm) run { model.repo.deleteEntry(entry.id, it) } else confirm = true }) {
                    Text(stringResource(if (confirm) Res.string.nutrition_confirm_delete else Res.string.nutrition_delete), color = MaterialTheme.colorScheme.error)
                }
            }
        },
        confirmButton = {
            Button(enabled = !busy && value != null && value > 0, onClick = { run { model.repo.updateEntry(entry.id, value!!, meal, it) } }) { Text(stringResource(Res.string.nutrition_save)) }
        },
        dismissButton = { TextButton(onClick = onClose) { Text(stringResource(Res.string.nutrition_cancel)) } },
    )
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
    var error by remember { mutableStateOf<RequestError?>(null) }
    val fromMacros = caloriesFromMacros(parseNum(pro) ?: 0.0, parseNum(carb) ?: 0.0, parseNum(fat) ?: 0.0)
    fun parsed(s: String): Double? = if (s.isBlank()) null else parseNum(s)?.let { Math.round(it).toDouble() }
    val gram = stringResource(Res.string.nutrition_grams_short)
    @Composable fun field(value: String, label: String, set: (String) -> Unit) = OutlinedTextField(
        value, { set(it.filter { c -> c.isDigit() }) }, singleLine = true, label = { Text(label) }, modifier = Modifier.fillMaxWidth(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
    )
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(Res.string.nutrition_goals_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                Text(stringResource(Res.string.nutrition_goals_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                field(cal, stringResource(Res.string.nutrition_goals_calories)) { cal = it }
                field(pro, stringResource(Res.string.nutrition_macro_protein) + " ($gram)") { pro = it }
                field(carb, stringResource(Res.string.nutrition_macro_carbs) + " ($gram)") { carb = it }
                field(fat, stringResource(Res.string.nutrition_macro_fat) + " ($gram)") { fat = it }
                if (cal.isEmpty() && fromMacros > 0) TextButton(onClick = { cal = fromMacros.toString() }) { Text(stringResource(Res.string.nutrition_goals_use_macros, fromMacros.toString())) }
                error?.let { Text(errorText(it), color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(enabled = !busy, onClick = {
                busy = true
                scope.launch {
                    val r = model.mutate { model.repo.setGoals(Goals(parsed(cal), parsed(pro), parsed(carb), parsed(fat)), it) }
                    busy = false
                    if (r == null) onClose() else error = r
                }
            }) { Text(stringResource(Res.string.nutrition_save)) }
        },
        dismissButton = { TextButton(onClick = onClose) { Text(stringResource(Res.string.nutrition_cancel)) } },
    )
}
