@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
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

/** The food, how much of it, and what that adds up to. The same for logging, a meal's item and a change of either. */
@Composable
internal fun PickAmount(pick: FoodPick, input: AmountInput, onChange: (AmountInput) -> Unit) {
    val p = nexusPalette()
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(pick.emoji ?: "🍽️", style = MaterialTheme.typography.headlineMedium)
        Column {
            Text(pick.name, style = MaterialTheme.typography.titleMedium, color = p.text)
            pick.base?.brand?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = p.muted) }
            Text(perText(pick), style = MaterialTheme.typography.bodySmall, color = p.muted)
        }
    }
    AmountField(
        input, pick.options, stringResource(Res.string.nutrition_amount), onChange = onChange,
        supportingText = input.value?.let { v -> input.option.grams?.takeIf { input.option.isCount }?.let { stringResource(Res.string.nutrition_equals, amountText(v * it, if (pick.unit == "ml") "ml" else "g", null)) } },
    )
    // Quick amounts: the chosen one is outlined, the rest are plain; typing a custom amount selects none.
    FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        amountPresets(input.option, pick.start.value.takeIf { pick.start.option.id == input.option.id }).forEach { v ->
            NxButton(if (input.option.isCount) plainNumber(v) else optionAmountText(v, input.option), { onChange(AmountInput.of(v, input.option)) }, variant = if (input.value == v) NxButtonVariant.Outline else NxButtonVariant.Ghost)
        }
    }
    TotalsRow(pick.totals(input))
}

/** "95 kcal per 100 g". */
@Composable
internal fun perText(pick: FoodPick): String =
    kcalText(kotlin.math.floor(pick.per.calories + 0.5)) + " " + basisText(pick.unit, pick.options.firstOrNull { it.isCount }?.label, pick.unitKind)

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
            Text(perText(pick) + "\u00A0· " + macroLine(pick.per.protein, pick.per.carbs, pick.per.fat), style = small, color = p.muted)
        }
    }
}

@Composable
/** Whether the name on screen is our own translation. */
internal fun BaseFood.isTranslated(language: String): Boolean =
    if (language == "en") autoTranslated.en && nameEn.isNotBlank() else autoTranslated.he && nameHe.isNotBlank()

@Composable
internal fun MealText(m: SavedMeal, modifier: Modifier = Modifier) {
    val p = nexusPalette()
    val count = if (m.items.size == 1) stringResource(Res.string.nutrition_meal_count_one) else stringResource(Res.string.nutrition_meal_count_many, m.items.size.toString())
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(m.emoji ?: "🍽️", style = MaterialTheme.typography.titleMedium)
        Column(Modifier.weight(1f)) {
            Text(m.name, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), color = p.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                count + "\u00A0· " + kcalText(m.perPortion.calories) + " " + basisText("unit", null, "serving") + "\u00A0· " + macroLine(m.perPortion.protein, m.perPortion.carbs, m.perPortion.fat),
                style = MaterialTheme.typography.bodySmall, color = p.muted,
            )
        }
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
