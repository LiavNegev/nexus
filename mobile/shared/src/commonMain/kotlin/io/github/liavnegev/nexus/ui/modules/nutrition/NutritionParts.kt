@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.repo.BaseFood
import io.github.liavnegev.nexus.data.repo.Nutrients
import io.github.liavnegev.nexus.data.repo.SavedMeal
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import io.github.liavnegev.nexus.ui.rememberChoice
import org.jetbrains.compose.resources.stringResource

// Pieces the nutrition screens share: the amount field, food rows, stars, menus, attribution.

/** A number and its unit. Another unit converts the number when it can (1.5 kg -> 1500 g). */
@Composable
internal fun AmountField(
    input: AmountInput, options: List<UnitOption>, label: String, modifier: Modifier = Modifier,
    placeholder: String? = null, supportingText: String? = null, isError: Boolean = false, onChange: (AmountInput) -> Unit,
) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = nexusPalette().text)
        // Both boxes keep one height, also with large text.
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            NxTextField(
                input.text, { onChange(input.typed(it.take(12))) }, Modifier.weight(1f), placeholder = placeholder, isError = isError,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
            )
            UnitSelect(input.option, options, Modifier.weight(1f).fillMaxHeight()) { onChange(input.switchTo(it)) }
        }
        if (supportingText != null) Text(supportingText, style = MaterialTheme.typography.bodySmall, color = if (isError) nexusPalette().danger else nexusPalette().muted)
    }
}

/** The unit beside the number: a menu, or only its name when there is nothing to choose. */
@Composable
private fun UnitSelect(selected: UnitOption, options: List<UnitOption>, modifier: Modifier, onSelect: (UnitOption) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val p = nexusPalette()
    val shape = RoundedCornerShape(NexusRadius.lg)
    val choice = options.size > 1
    val description = stringResource(Res.string.nutrition_unit_select, optionName(selected))
    Box(modifier) {
        Row(
            Modifier.fillMaxSize().heightIn(min = 56.dp).clip(shape).background(if (choice) p.surface else p.surface2).border(1.dp, p.border, shape)
                .then(if (choice) Modifier.clickable(role = Role.DropdownList) { open = true } else Modifier)
                .clearAndSetSemantics {
                    contentDescription = description
                    if (choice) { role = Role.DropdownList; onClick { open = true; true } }
                }
                .padding(horizontal = NexusSpace.md, vertical = NexusSpace.xs),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.xs),
        ) {
            Text(optionName(selected), style = MaterialTheme.typography.bodyLarge, color = p.text, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (choice) Icon(Lucide.ChevronDown, null, tint = p.muted, modifier = Modifier.size(18.dp))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, containerColor = p.surface) {
            options.forEach { o ->
                val name = optionName(o)
                val weight = o.grams?.takeIf { o.isCount }?.let { amountText(it, "g", null) }
                DropdownMenuItem(
                    text = { Text(if (weight != null) stringResource(Res.string.nutrition_unit_with_weight, name, weight) else name, color = p.text) },
                    onClick = { open = false; if (o != selected) onSelect(o) },
                    trailingIcon = if (o == selected) ({ Icon(Lucide.Check, null, tint = p.accent, modifier = Modifier.size(16.dp)) }) else null,
                )
            }
        }
    }
}

// --- The quantity picker --------------------------------------------------------------------

/**
 * The food, what the amount adds up to, and how much of it: the same for logging a food, a saved
 * meal or a recipe, for an ingredient, and for changing any of them. Each part has its own area:
 * plus and minus with their step, then the quick amounts. [action] sits beside the name.
 */
@Composable
internal fun PickAmount(pick: FoodPick, input: AmountInput, onBack: (() -> Unit)? = null, action: (@Composable () -> Unit)? = null, onChange: (AmountInput) -> Unit) {
    PickHeader(pick.emoji, pick.name, listOfNotNull(pick.base?.brand, perText(pick)), onBack, action)
    TotalsCard(pick.totals(input))
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(stringResource(Res.string.nutrition_amount), style = MaterialTheme.typography.titleSmall, color = nexusPalette().text, modifier = Modifier.weight(1f))
        if (pick.options.size > 1) UnitSelect(input.option, pick.options, Modifier.weight(1.4f).height(IntrinsicSize.Min), onSelect = { onChange(input.switchTo(it)) })
        else Text(optionName(input.option), style = MaterialTheme.typography.bodyLarge, color = nexusPalette().muted)
    }
    Stepper(input, if (pick.unit == "ml") "ml" else "g", onChange)
    QuickAmounts(pick, input, onChange)
}

/** The name as the title, with what tells the food apart under it. */
@Composable
internal fun PickHeader(emoji: String?, name: String, details: List<String>, onBack: (() -> Unit)? = null, action: (@Composable () -> Unit)? = null) {
    val p = nexusPalette()
    @Composable fun title(modifier: Modifier) = Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        if (onBack != null) NxIconButton(Lucide.ChevronLeft, stringResource(Res.string.nutrition_back), onBack, mirrorInRtl = true, needsServer = false)
        Text(emoji ?: "🍽️", style = MaterialTheme.typography.headlineSmall)
        Column(Modifier.weight(1f)) {
            Text(name, style = MaterialTheme.typography.titleLarge, color = p.text, modifier = Modifier.semantics { heading() })
            details.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = p.muted) }
        }
    }
    if (action != null) BesideOrBelow(action) { title(it) } else title(Modifier.fillMaxWidth())
}

/** Minus, the number to type over, plus; under them what units weigh together ([measure]: g or ml) and how much one tap changes. */
@Composable
private fun Stepper(input: AmountInput, measure: String, onChange: (AmountInput) -> Unit) {
    val steps = amountSteps(input.option)
    val unit = if (input.option.isCount) "count" else input.option.unit
    var step by rememberChoice("nutrition.step.$unit", defaultStep(input.option), steps)
    val stepText = optionAmountText(step, input.option)
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            StepButton(Lucide.Minus, stringResource(Res.string.nutrition_step_less, stepText), input.stepped(-step), onChange)
            AmountBox(input, onChange, Modifier.weight(1f).fillMaxHeight())
            StepButton(Lucide.Plus, stringResource(Res.string.nutrition_step_more, stepText), input.stepped(step), onChange)
        }
        input.value?.let { v ->
            val grams = input.option.grams?.takeIf { input.option.isCount } ?: return@let
            Text(
                stringResource(Res.string.nutrition_equals, amountText(v * grams, measure, null)), style = MaterialTheme.typography.bodyMedium,
                color = nexusPalette().muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth(),
            )
        }
        Text(stringResource(Res.string.nutrition_step), style = NexusType.label, color = nexusPalette().muted, modifier = Modifier.padding(top = NexusSpace.xs))
        ChoiceRow(steps.map { it to if (input.option.isCount) plainNumber(it) else plainNumber(it) + " " + optionName(input.option) }, step) { step = it }
    }
}

/** Off when there is nowhere to go: an amount never reaches 0. */
@Composable
private fun StepButton(icon: ImageVector, description: String, next: AmountInput?, onChange: (AmountInput) -> Unit) {
    val p = nexusPalette()
    val shape = RoundedCornerShape(NexusRadius.lg)
    Box(
        Modifier.size(width = 72.dp, height = 60.dp).clip(shape).background(p.surface2).border(1.dp, p.border, shape)
            .clickable(enabled = next != null, role = Role.Button) { next?.let(onChange) }.semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = if (next != null) p.text else p.muted.copy(alpha = 0.4f), modifier = Modifier.size(28.dp)) }
}

/** The number, large and centred. A tap selects all of it, so typing replaces it. */
@Composable
private fun AmountBox(input: AmountInput, onChange: (AmountInput) -> Unit, modifier: Modifier) {
    val p = nexusPalette()
    val label = stringResource(Res.string.nutrition_amount)
    val shape = RoundedCornerShape(NexusRadius.lg)
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    var field by remember { mutableStateOf(TextFieldValue(input.text)) }
    // The text also changes from outside (plus, a quick amount, another unit).
    val shown = if (field.text == input.text) field else TextFieldValue(input.text, TextRange(input.text.length))
    LaunchedEffect(focused) { if (focused) field = shown.copy(selection = TextRange(0, shown.text.length)) }
    BasicTextField(
        shown,
        { next -> if (next.text.length <= 12) { field = next; if (next.text != input.text) onChange(input.typed(next.text)) } },
        modifier.clip(shape).background(p.surface).border(if (focused) 2.dp else 1.dp, if (focused) p.accent else p.border, shape).semantics { contentDescription = label },
        singleLine = true, interactionSource = source, cursorBrush = SolidColor(p.accent),
        textStyle = MaterialTheme.typography.headlineSmall.merge(NexusNumbers).copy(color = p.text, textAlign = TextAlign.Center),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
        decorationBox = { inner -> Box(Modifier.padding(horizontal = NexusSpace.sm), contentAlignment = Alignment.Center) { inner() } },
    )
}

/** One tap to a usual amount; for a saved meal also all of it. */
@Composable
private fun QuickAmounts(pick: FoodPick, input: AmountInput, onChange: (AmountInput) -> Unit) {
    val p = nexusPalette()
    @Composable fun cell(text: String, amount: AmountInput, modifier: Modifier) {
        val on = input.option.id == amount.option.id && input.value == amount.value
        val shape = RoundedCornerShape(NexusRadius.lg)
        Box(
            modifier.heightIn(min = 48.dp).clip(shape).background(if (on) p.surface2 else p.surface).border(if (on) 2.dp else 1.dp, if (on) p.text else p.border, shape)
                .clickable(role = Role.Button) { onChange(amount) }.semantics { selected = on }.padding(horizontal = 6.dp),
            contentAlignment = Alignment.Center,
        ) { FitText(text, MaterialTheme.typography.labelLarge) }
    }
    val usual = pick.start.value.takeIf { pick.start.option.id == input.option.id }
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Text(stringResource(Res.string.nutrition_quick_amounts), style = NexusType.label, color = p.muted)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            amountPresets(input.option, usual).forEach { v ->
                cell(if (input.option.isCount) plainNumber(v) else optionAmountText(v, input.option), AmountInput.of(v, input.option), Modifier.weight(1f))
            }
        }
        val count = pick.options.firstOrNull { it.isCount }
        if (pick.meal != null && count != null && pick.meal.portions != 1.0) cell(
            stringResource(if (pick.meal.isRecipe) Res.string.nutrition_whole_recipe else Res.string.nutrition_whole_meal, plainNumber(pick.meal.portions)),
            AmountInput.of(pick.meal.portions, count), Modifier.fillMaxWidth(),
        )
    }
}

/** A few choices side by side, equally wide and tall enough for a finger; two lines when one would shrink the text too much. */
@Composable
internal fun <T> ChoiceRow(options: List<Pair<T, String>>, selected: T?, modifier: Modifier = Modifier, onSelect: (T) -> Unit) {
    val p = nexusPalette()
    val shape = RoundedCornerShape(NexusRadius.lg)
    val style = MaterialTheme.typography.labelLarge
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    BoxWithConstraints(modifier.fillMaxWidth()) {
        fun scale(perLine: Int): Float {
            val room = with(density) { ((maxWidth - 6.dp) / perLine - 8.dp).roundToPx() }
            return fitScale(options.map { measurer.measure(it.second, style, softWrap = false, maxLines = 1).size.width + 1 }, room)
        }
        val perLine = if (options.size > 3 && scale(options.size) < 0.78f) (options.size + 1) / 2 else options.size
        val factor = scale(perLine)
        Column(Modifier.fillMaxWidth().clip(shape).border(1.dp, p.border, shape).background(p.surface).padding(3.dp)) {
            options.chunked(perLine).forEach { line ->
                Row(Modifier.fillMaxWidth()) {
                    line.forEach { (value, label) ->
                        val on = value == selected
                        Box(
                            Modifier.weight(1f).heightIn(min = 48.dp).clip(RoundedCornerShape(NexusRadius.md))
                                .then(if (on) Modifier.background(p.surface2).border(1.dp, p.border, RoundedCornerShape(NexusRadius.md)) else Modifier)
                                .clickable { onSelect(value) }.semantics { role = Role.RadioButton; this.selected = on },
                            contentAlignment = Alignment.Center,
                        ) { Text(label, style = if (factor < 1f) style.scaled(factor) else style, color = if (on) p.text else p.muted, maxLines = 1, softWrap = false) }
                    }
                    repeat(perLine - line.size) { Box(Modifier.weight(1f)) }
                }
            }
        }
    }
}

/** "95 kcal per 100 g". */
@Composable
internal fun perText(pick: FoodPick): String =
    kcalText(kotlin.math.floor(pick.per.calories + 0.5)) + " " + perBasisText(pick)

/** "per 100 g", "per slice". */
@Composable
private fun perBasisText(pick: FoodPick): String =
    basisText(pick.unit, (pick.start.option.takeIf { it.isCount } ?: pick.options.firstOrNull { it.isCount })?.label, pick.unitKind)

/**
 * The values under a food, in every list: calories in the text colour and each macro in its own, as
 * in the picker and the day's summary. [amount] or [basis] says what they are for; [calories] is off
 * where the row shows them elsewhere.
 */
@Composable
internal fun ValuesLine(n: Nutrients, amount: String? = null, basis: String? = null, calories: Boolean = true) {
    val p = nexusPalette()
    val kcal = kcalText(kotlin.math.floor(n.calories + 0.5))
    val macros = listOf(
        stringResource(Res.string.nutrition_short_protein, displayNumber(n.protein)) to macroColor("protein"),
        stringResource(Res.string.nutrition_short_carbs, displayNumber(n.carbs)) to macroColor("carbs"),
        stringResource(Res.string.nutrition_short_fat, displayNumber(n.fat)) to macroColor("fat"),
    )
    Text(
        buildAnnotatedString {
            // The dot stays with the part before it when the line wraps.
            fun next() { if (length > 0) append("\u00A0· ") }
            if (amount != null) append(amount)
            if (calories) { next(); withStyle(SpanStyle(color = p.text)) { append(kcal) }; if (basis != null) append(" $basis") }
            macros.forEach { (text, color) -> next(); withStyle(SpanStyle(color = color, fontWeight = FontWeight.Medium)) { append(text) } }
        },
        style = MaterialTheme.typography.bodySmall, color = p.muted,
    )
}

/** The live sum on its own ground, at the top of every amount. */
@Composable
internal fun TotalsCard(t: Nutrients?) {
    Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(NexusRadius.xl)).background(nexusPalette().surface2).padding(horizontal = NexusSpace.xs, vertical = NexusSpace.md)) { TotalsRow(t) }
}

@Composable
internal fun TotalsRow(t: Nutrients?) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
        @Composable fun cell(value: String, label: String, color: Color) = Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
            FitText(value, MaterialTheme.typography.titleMedium.merge(NexusNumbers), color = color)
            FitText(label, NexusType.label, color = nexusPalette().muted, minSize = 8.sp())
        }
        cell(t?.let { displayNumber(it.calories) } ?: "–", stringResource(Res.string.nutrition_kcal_unit), nexusPalette().text)
        cell(t?.let { displayNumber(it.protein) } ?: "–", stringResource(Res.string.nutrition_macro_protein), macroColor("protein"))
        cell(t?.let { displayNumber(it.carbs) } ?: "–", stringResource(Res.string.nutrition_macro_carbs), macroColor("carbs"))
        cell(t?.let { displayNumber(it.fat) } ?: "–", stringResource(Res.string.nutrition_macro_fat), macroColor("fat"))
    }
}

private fun Int.sp() = androidx.compose.ui.unit.TextUnit(toFloat(), androidx.compose.ui.unit.TextUnitType.Sp)

/** A food in a list: name, brand and marks, values. */
@Composable
internal fun FoodText(pick: FoodPick, modifier: Modifier = Modifier) {
    val p = nexusPalette()
    val base = pick.base
    val small = MaterialTheme.typography.bodySmall
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(pick.emoji ?: "🍽️", style = MaterialTheme.typography.titleMedium)
        Column(Modifier.weight(1f)) {
            Text(pick.name, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), color = p.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val incomplete = base?.incomplete == true
            val translated = base != null && base.isTranslated(LocalUiLanguage.current)
            if (base?.brand != null || incomplete || translated) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                base.brand?.let { Text(it, style = small, color = p.text) }
                if (translated) Icon(Lucide.Languages, stringResource(Res.string.nutrition_auto_translated), tint = p.muted, modifier = Modifier.size(13.dp))
                if (incomplete) Text(stringResource(Res.string.nutrition_incomplete), style = small, color = p.muted)
            }
            pick.meal?.let { Text(mealDetails(it), style = small, color = p.muted) }
            ValuesLine(pick.per, basis = perBasisText(pick))
        }
    }
}

/** Whether the name on screen is our own translation. */
internal fun BaseFood.isTranslated(language: String): Boolean =
    if (language == "en") autoTranslated.en && nameEn.isNotBlank() else autoTranslated.he && nameHe.isNotBlank()

/** "Recipe · 4 servings · 1,200 g", "Meal · Lunch · 3 foods · 620 g". */
@Composable
internal fun mealDetails(m: SavedMeal): String = listOfNotNull(
    stringResource(if (m.isRecipe) Res.string.nutrition_kind_recipe else Res.string.nutrition_kind_meal),
    m.slot?.takeIf { !m.isRecipe && it in MEALS }?.let { mealName(it) },
    if (m.isRecipe) servingsText(m.portions) else if (m.items.size == 1) stringResource(Res.string.nutrition_meal_count_one) else stringResource(Res.string.nutrition_meal_count_many, m.items.size.toString()),
    m.totalGrams?.let { amountText(kotlin.math.floor(it + 0.5).coerceAtLeast(1.0), "g", null) },
).joinToString("\u00A0· ")

@Composable
internal fun servingsText(v: Double): String = if (v == 1.0) stringResource(Res.string.nutrition_servings_one) else stringResource(Res.string.nutrition_servings_many, plainNumber(v))

/** A meal or recipe in numbers: one serving, 100 g and all of it, with a word on where the weight comes from. */
@Composable
internal fun MealFactsCard(facts: MealFacts, portions: Double, recipe: Boolean) {
    val p = nexusPalette()
    @Composable fun part(label: String, n: Nutrients) = Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = p.text)
        TotalsRow(sumNutrients(listOf(n)))
    }
    val weight = facts.totalGrams?.let { "\u00A0· " + amountText(kotlin.math.floor(it + 0.5).coerceAtLeast(1.0), "g", null) } ?: ""
    val portionWeight = facts.portionGrams?.let { "\u00A0· " + amountText(kotlin.math.floor(it + 0.5).coerceAtLeast(1.0), "g", null) } ?: ""
    val estimated = facts.weightFromParts && facts.totalGrams != null
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(NexusRadius.xl)).background(p.surface2).padding(NexusSpace.md), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        if (portions != 1.0) { part(stringResource(Res.string.nutrition_one_serving) + portionWeight, facts.perPortion); NxDivider() }
        if (recipe) {
            when {
                // The field above says what is wrong with the weight.
                facts.implausibleWeight -> {}
                facts.per100 != null -> {
                    part(stringResource(Res.string.nutrition_in_100_g) + if (estimated) "\u00A0· " + stringResource(Res.string.nutrition_estimate) else "", facts.per100)
                    if (estimated) Text(stringResource(Res.string.nutrition_estimate_note), style = MaterialTheme.typography.bodySmall, color = p.muted)
                }
                else -> Text(stringResource(Res.string.nutrition_needs_final_weight), style = MaterialTheme.typography.bodyMedium, color = p.muted)
            }
            if (!facts.implausibleWeight) NxDivider()
        }
        part(stringResource(if (recipe) Res.string.nutrition_all_recipe else Res.string.nutrition_all_meal) + weight, facts.totals)
    }
}

@Composable
internal fun StarButton(on: Boolean, name: String, enabled: Boolean = true, onToggle: (Boolean) -> Unit) {
    NxIconButton(
        if (on) Lucide.StarFilled else Lucide.Star,
        stringResource(if (on) Res.string.nutrition_favorite_remove else Res.string.nutrition_favorite_add, name),
        onClick = { onToggle(!on) }, tint = if (on) nexusPalette().accent else nexusPalette().muted, enabled = enabled,
    )
}

internal class RowAction(val label: String, val icon: ImageVector, val danger: Boolean = false, val run: () -> Unit)

/** The "⋮" of a row. */
@Composable
internal fun RowMenu(name: String, actions: List<RowAction>) {
    var open by remember { mutableStateOf(false) }
    val p = nexusPalette()
    Box {
        NxIconButton(Lucide.MoreVertical, stringResource(Res.string.nutrition_more, name), onClick = { open = true }, tint = p.muted)
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, containerColor = p.surface) {
            actions.forEach { a ->
                val color = if (a.danger) p.danger else p.text
                DropdownMenuItem(
                    text = { Text(a.label, color = color) }, onClick = { open = false; a.run() },
                    leadingIcon = { Icon(a.icon, null, tint = color, modifier = Modifier.size(18.dp)) },
                )
            }
        }
    }
}

@Composable
internal fun ConfirmDialog(title: String, body: String, confirm: String, onCancel: () -> Unit, error: String? = null, enabled: Boolean = true, needsServer: Boolean = true, onConfirm: () -> Unit) {
    AlertDialog(
        onDismissRequest = onCancel,
        title = { Text(title, style = NexusType.cardTitle(title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                MutedText(body)
                error?.let { Text(it, color = nexusPalette().danger) }
            }
        },
        confirmButton = { NxButton(confirm, onConfirm, variant = NxButtonVariant.Danger, enabled = enabled, needsServer = needsServer) },
        dismissButton = { NxButton(stringResource(Res.string.nutrition_cancel), onCancel, variant = NxButtonVariant.Ghost, needsServer = false) },
        containerColor = nexusPalette().surface,
    )
}

@Composable
internal fun CheckRow(checked: Boolean, label: String, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(role = Role.Checkbox) { onChange(!checked) }, verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked, onChange, colors = CheckboxDefaults.colors(checkedColor = nexusPalette().accent, checkmarkColor = nexusPalette().accentFg))
        Text(label, color = nexusPalette().text)
    }
}

@Composable
internal fun ErrorLine(message: String, onRetry: (() -> Unit)? = null, modifier: Modifier = Modifier) {
    val p = nexusPalette()
    FlowRow(
        modifier.fillMaxWidth().clip(RoundedCornerShape(NexusRadius.lg)).background(p.dangerSoft).padding(PaddingValues(horizontal = 12.dp, vertical = 10.dp)),
        horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm), itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Text(message, style = MaterialTheme.typography.bodyMedium, color = p.text)
        if (onRetry != null) NxButton(stringResource(Res.string.nutrition_retry), onRetry, variant = NxButtonVariant.Outline, icon = Lucide.RotateCw, needsServer = false)
    }
}

private const val OFF_URL = "https://world.openfoodfacts.org"
private const val ODBL_URL = "https://opendatacommons.org/licenses/odbl/1-0/"

/** The attribution the Open Food Facts licence asks for, wherever its values are on screen. */
@Composable
internal fun OffNotice(modifier: Modifier = Modifier) {
    val p = nexusPalette()
    val links = listOf("Open Food Facts" to OFF_URL, "Open Database License (ODbL)" to ODBL_URL)
    val full = stringResource(Res.string.nutrition_off_notice, links[0].first, links[1].first)
    val style = TextLinkStyles(SpanStyle(color = p.text, textDecoration = TextDecoration.Underline))
    Text(
        buildAnnotatedString {
            var at = 0
            for ((name, url) in links) {
                val i = full.indexOf(name, at)
                if (i < 0) continue
                append(full.substring(at, i))
                withLink(LinkAnnotation.Url(url, style)) { append(name) }
                at = i + name.length
            }
            append(full.substring(at))
        },
        style = MaterialTheme.typography.bodySmall, color = p.muted, modifier = modifier,
    )
}
