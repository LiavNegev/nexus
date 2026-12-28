package io.github.liavnegev.nexus.ui.kit

import androidx.compose.ui.unit.TextUnit
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.isSpecified
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.ui.text.TextStyle
import io.github.liavnegev.nexus.theme.LocalNexusFonts
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LedTone
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.modules.Destination

/*
 * The web panel's building blocks in Compose, ported from apps/web/src/components/ui.tsx,
 * segmented.tsx, module-icon.tsx and the globals.css utilities (.card, .btn-primary, type-*).
 * Every page builds on these so the app and the website look like one product.
 * A phone has no hover, so where the web lights up on hover the app lights up while pressed.
 */

// ------------------------------------------------------------------ card

/**
 * `.card`: 20dp corners, a border at 70%, the surface colour, 20dp padding (`p-5`).
 * With [onClick] the whole card is one tap target, like the web's linked cards.
 * A card is a block on the web, so it takes the full width unless [fillWidth] is false.
 */
@Composable
fun NxCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    fillWidth: Boolean = true,
    padding: PaddingValues = PaddingValues(20.dp),
    spacing: Dp = NexusSpace.md,
    content: @Composable ColumnScope.() -> Unit,
) {
    val p = nexusPalette()
    val shape = RoundedCornerShape(NexusRadius.xl)
    Column(
        modifier
            .then(if (fillWidth) Modifier.fillMaxWidth() else Modifier)
            .clip(shape)
            .background(p.surface)
            .border(1.dp, p.border.copy(alpha = 0.7f), shape)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(padding),
        verticalArrangement = Arrangement.spacedBy(spacing),
        content = content,
    )
}

// ------------------------------------------------------------------ buttons

enum class NxButtonVariant { Primary, Outline, Ghost, Danger }

/**
 * True while the server cannot be reached on a page whose actions need it (ModuleScaffold
 * provides it): buttons that send something to the server show as disabled. Buttons that work
 * offline (retry, navigation, local toggles) pass `needsServer = false`.
 */
val LocalServerActionsBlocked = androidx.compose.runtime.compositionLocalOf { false }

/**
 * `Button` from ui.tsx: 40dp high (48dp touch area), rounded-lg corners, 14sp medium.
 * Primary is solid orange with near-black text and a soft orange glow under it (`btn-primary`);
 * disabled is a real grey state, never a faded orange.
 */
@Composable
fun NxButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: NxButtonVariant = NxButtonVariant.Primary,
    enabled: Boolean = true,
    icon: ImageVector? = null,
    fullWidth: Boolean = false,
    needsServer: Boolean = true,
) {
    val enabled = enabled && !(needsServer && LocalServerActionsBlocked.current)
    val p = nexusPalette()
    val shape = RoundedCornerShape(NexusRadius.lg)
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val (bg, fg, border) = when {
        !enabled -> Triple(p.surface2, p.muted, p.border)
        variant == NxButtonVariant.Primary -> Triple(if (pressed) p.accentPressed else p.accent, p.accentFg, p.accent)
        variant == NxButtonVariant.Danger -> Triple(if (pressed) p.danger.copy(alpha = 0.85f) else p.danger, p.dangerFg, p.danger)
        variant == NxButtonVariant.Outline -> Triple(if (pressed) p.surface2 else p.surface, p.text, p.border)
        else -> Triple(if (pressed) p.surface2 else Color.Transparent, p.text, Color.Transparent)
    }
    val glow = enabled && variant == NxButtonVariant.Primary
    Row(
        modifier
            .then(if (fullWidth) Modifier.fillMaxWidth() else Modifier)
            .heightIn(min = 40.dp)
            .then(if (glow) Modifier.shadow(10.dp, shape, ambientColor = p.accent.copy(alpha = 0.6f), spotColor = p.accent.copy(alpha = 0.6f)) else Modifier)
            .clip(shape)
            .background(bg)
            .border(1.dp, border, shape)
            .clickable(enabled = enabled, role = Role.Button, interactionSource = source, indication = null, onClick = onClick)
            .padding(horizontal = NexusSpace.lg, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(18.dp))
        Text(text, color = fg, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * A round icon button (the web's top-bar `iconButton`): 40dp, muted icon, surface-2 while pressed.
 * [badge] > 0 shows the orange count bubble (notifications).
 */
@Composable
fun NxIconButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    badge: Int = 0,
    tint: Color? = null,
    enabled: Boolean = true,
    mirrorInRtl: Boolean = false,
    needsServer: Boolean = true,
) {
    val enabled = enabled && !(needsServer && LocalServerActionsBlocked.current)
    val p = nexusPalette()
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    Box(
        modifier
            .size(44.dp)
            .clip(CircleShape)
            .background(if (pressed) p.surface2 else Color.Transparent)
            .clickable(enabled = enabled, role = Role.Button, interactionSource = source, indication = null, onClick = onClick)
            .semantics { this.contentDescription = contentDescription },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            icon, contentDescription = null,
            tint = if (!enabled) p.muted.copy(alpha = 0.5f) else tint ?: p.text,
            modifier = Modifier.size(22.dp).then(if (mirrorInRtl && rtl) Modifier.graphicsLayer(scaleX = -1f) else Modifier),
        )
        if (badge > 0) {
            Box(
                Modifier.align(Alignment.TopStart).offset(x = 4.dp, y = 4.dp)
                    .defaultMinSize(minWidth = 18.dp, minHeight = 18.dp)
                    .clip(CircleShape).background(p.accent).padding(horizontal = 4.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(if (badge > 99) "99+" else badge.toString(), color = p.accentFg, fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.Bold, fontFamily = LocalNexusFonts.current.mono)
            }
        }
    }
}

/** On/off in the app's colours. */
@Composable
fun NxSwitch(checked: Boolean, onCheckedChange: ((Boolean) -> Unit)?, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val p = nexusPalette()
    Switch(
        checked = checked, onCheckedChange = onCheckedChange, modifier = modifier, enabled = enabled,
        colors = SwitchDefaults.colors(
            checkedTrackColor = p.accent, checkedThumbColor = p.accentFg,
            uncheckedTrackColor = p.surface2, uncheckedThumbColor = p.muted, uncheckedBorderColor = p.border,
        ),
    )
}

// ------------------------------------------------------------------ text field

/**
 * `Input` from ui.tsx, with its label above it as on the web forms: rounded-lg corners, a thin
 * border that turns orange while typing, the surface colour inside, placeholder in muted.
 */
@Composable
fun NxTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String? = null,
    singleLine: Boolean = true,
    enabled: Boolean = true,
    readOnly: Boolean = false,
    isError: Boolean = false,
    supportingText: String? = null,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    leadingIcon: (@Composable () -> Unit)? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    minLines: Int = 1,
) {
    val p = nexusPalette()
    Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (label != null) Text(label, style = MaterialTheme.typography.labelLarge, color = p.text)
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            enabled = enabled,
            readOnly = readOnly,
            singleLine = singleLine,
            minLines = minLines,
            isError = isError,
            textStyle = MaterialTheme.typography.bodyLarge,
            placeholder = placeholder?.let { { Text(it, style = MaterialTheme.typography.bodyLarge, color = p.muted) } },
            leadingIcon = leadingIcon,
            trailingIcon = trailingIcon,
            keyboardOptions = keyboardOptions,
            keyboardActions = keyboardActions,
            visualTransformation = visualTransformation,
            shape = RoundedCornerShape(NexusRadius.lg),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = p.surface, unfocusedContainerColor = p.surface, disabledContainerColor = p.surface2,
                focusedBorderColor = p.accent, unfocusedBorderColor = p.border, disabledBorderColor = p.border, errorBorderColor = p.danger,
                cursorColor = p.accent,
            ),
        )
        if (supportingText != null) Text(supportingText, style = MaterialTheme.typography.bodySmall, color = if (isError) p.danger else p.muted)
    }
}

// ------------------------------------------------------------------ segmented control

/**
 * `Segmented` (segmented.tsx): a pill-shaped group with a border; the chosen option sits on
 * surface-2 with a thin ring, the others are muted text. When the group is a little too wide for
 * the screen, the options move closer together and then shrink a little, so it stays one row;
 * only a group that is much too wide wraps onto a second line.
 */
@Composable
fun <T> NxSegmented(
    options: List<Pair<T, String>>,
    selected: T,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val p = nexusPalette()
    val style = MaterialTheme.typography.labelLarge
    val measurer = rememberTextMeasurer()
    BoxWithConstraints(modifier) {
        val density = LocalDensity.current
        val textWidth = with(density) { options.sumOf { measurer.measure(it.second, style, softWrap = false, maxLines = 1).size.width + 1 }.toDp() }
        val free = maxWidth - 4.dp - 4.dp * (options.size - 1)
        val roomyPad = NexusSpace.lg
        val sidePad = ((free - textWidth) / (options.size * 2)).coerceIn(SEGMENT_MIN_PAD, roomyPad)
        val scale = ((free - sidePad * (options.size * 2)) / textWidth).coerceIn(0f, 1f)
        val oneRow = scale >= SEGMENT_MIN_SCALE
        val labelStyle = if (oneRow && scale < 1f) style.scaled(scale) else style
        @OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
        androidx.compose.foundation.layout.FlowRow(
            Modifier
                .clip(RoundedCornerShape(24.dp))
                .border(1.dp, p.border, RoundedCornerShape(24.dp))
                .background(p.surface)
                .padding(2.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            options.forEach { (value, label) ->
                val on = value == selected
                Text(
                    label,
                    style = labelStyle,
                    color = if (on) p.text else p.muted,
                    modifier = Modifier
                        .clip(CircleShape)
                        .then(if (on) Modifier.background(p.surface2).border(1.dp, p.border, CircleShape) else Modifier)
                        .clickable(enabled = enabled) { onSelect(value) }
                        .semantics { role = Role.RadioButton; this.selected = on }
                        .padding(horizontal = if (oneRow) sidePad else roomyPad, vertical = 6.dp),
                )
            }
        }
    }
}

private val SEGMENT_MIN_PAD = 7.dp
private const val SEGMENT_MIN_SCALE = 0.82f

/** The style at [factor] of its size. A theme may leave the letter spacing unspecified, which cannot be multiplied. */
internal fun TextStyle.scaled(factor: Float): TextStyle = copy(
    fontSize = if (fontSize.isSpecified) fontSize * factor else fontSize,
    letterSpacing = if (letterSpacing.isSpecified) letterSpacing * factor else letterSpacing,
)

/** The font scale (at most 1) at which the widest of [widths] fits [available]; all options share it. */
internal fun fitScale(widths: List<Int>, available: Int): Float {
    val widest = widths.maxOrNull() ?: 0
    return if (widest <= available || widest == 0) 1f else available.coerceAtLeast(0).toFloat() / widest
}

/**
 * The same pill group as a page's tab row: full width, every tab equally wide, always one line.
 * When the longest label does not fit its tab (narrow phone, large font), all labels shrink
 * together, so they stay one size.
 */
@Composable
fun <T> NxTabs(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit, modifier: Modifier = Modifier) {
    val p = nexusPalette()
    val shape = RoundedCornerShape(24.dp)
    val style = MaterialTheme.typography.labelLarge
    val measurer = rememberTextMeasurer()
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val gap = 2.dp
        val sidePad = 4.dp
        val tab = (maxWidth - gap * 2 - gap * (options.size - 1)) / options.size
        val room = with(LocalDensity.current) { (tab - sidePad * 2).roundToPx() }
        val scale = fitScale(options.map { measurer.measure(it.second, style, softWrap = false, maxLines = 1).size.width }, room - 1)
        val labelStyle = if (scale == 1f) style else style.scaled(scale)
        Row(
            Modifier.fillMaxWidth().clip(shape).border(1.dp, p.border, shape).background(p.surface).padding(gap),
            horizontalArrangement = Arrangement.spacedBy(gap),
        ) {
            options.forEach { (value, label) ->
                val on = value == selected
                Text(
                    label,
                    style = labelStyle,
                    color = if (on) p.text else p.muted,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    softWrap = false,
                    modifier = Modifier.weight(1f)
                        .clip(CircleShape)
                        .then(if (on) Modifier.background(p.surface2).border(1.dp, p.border, CircleShape) else Modifier)
                        .clickable { onSelect(value) }
                        .semantics { role = Role.Tab; this.selected = on }
                        .padding(horizontal = sidePad, vertical = 6.dp),
                )
            }
        }
    }
}

// ------------------------------------------------------------------ headings and icons

/** `type-page-title`, with an optional muted subtitle under it (the home greeting, page intros). */
@Composable
fun PageTitle(text: String, modifier: Modifier = Modifier, subtitle: String? = null) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(text, style = NexusType.pageTitle(text), color = nexusPalette().text)
        if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodyLarge, color = nexusPalette().muted)
    }
}

/** A section heading inside a page (`type-card-title`), with an optional action at the end. */
@Composable
fun SectionHeader(text: String, modifier: Modifier = Modifier, action: @Composable RowScope.() -> Unit = {}) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = NexusType.cardTitle(text), color = nexusPalette().text, modifier = Modifier.weight(1f))
        action()
    }
}

/** A figure that stays on one line: it steps down in size when its card is narrow or the font large. */
@Composable
fun FitText(text: String, style: TextStyle, modifier: Modifier = Modifier, color: Color = nexusPalette().text, minSize: TextUnit = 10.sp) {
    BasicText(
        text, modifier, style = style.copy(color = color), maxLines = 1, softWrap = false,
        autoSize = TextAutoSize.StepBased(minFontSize = minSize, maxFontSize = style.fontSize, stepSize = 0.5.sp),
    )
}

/**
 * Text with its button beside it, as on the web. On a narrow phone or with a large font the button
 * goes under the text, which would otherwise be left with a column one word (or letter) wide.
 */
@Composable
fun BesideOrBelow(action: @Composable () -> Unit, content: @Composable (Modifier) -> Unit) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        if (maxWidth / LocalDensity.current.fontScale >= 280.dp) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                content(Modifier.weight(1f))
                action()
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                content(Modifier.fillMaxWidth())
                action()
            }
        }
    }
}

/** A muted helper line (`text-sm text-muted`). */
@Composable
fun MutedText(text: String, modifier: Modifier = Modifier, maxLines: Int = Int.MAX_VALUE) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = nexusPalette().muted, modifier = modifier, maxLines = maxLines, overflow = TextOverflow.Ellipsis)
}

/** The web's module icons (module-icon.tsx) for each page, plus the pages that are not modules. */
fun destinationIcon(d: Destination): ImageVector = when (d) {
    Destination.SHOPPING -> Lucide.ShoppingCart
    Destination.CALENDAR -> Lucide.CalendarDays
    Destination.TASKS -> Lucide.CircleCheckBig
    Destination.FINANCE -> Lucide.Wallet
    Destination.NUTRITION -> Lucide.UtensilsCrossed
    Destination.SMART_HOME -> Lucide.House
    Destination.PRINTER -> Lucide.Printer
    Destination.SERVER -> Lucide.Server
    Destination.APPS -> Lucide.Store
    Destination.ADMIN -> Lucide.ShieldCheck
    Destination.NOTIFICATIONS -> Lucide.Bell
    Destination.SHARED -> Lucide.Share2
    Destination.ACCOUNT -> Lucide.UserRound
}

/** Same, by `GET /modules` / brief module id. */
fun moduleIcon(moduleId: String): ImageVector =
    Destination.entries.firstOrNull { it.moduleId == moduleId }?.let(::destinationIcon) ?: Lucide.LayoutDashboard

/**
 * A brief card's icon (brief-view.tsx): the module icon on a rounded surface-2 tile, muted, with
 * the status dot on its top corner (the dot replaces an "updated" line on every card).
 */
@Composable
fun ModuleBadge(icon: ImageVector, modifier: Modifier = Modifier, status: LedTone? = null, statusLabel: String? = null) {
    val p = nexusPalette()
    Box(modifier.size(32.dp)) {
        Box(Modifier.size(30.dp).align(Alignment.BottomStart).clip(RoundedCornerShape(NexusRadius.md)).background(p.surface2), contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = null, tint = p.muted, modifier = Modifier.size(17.dp))
        }
        if (status != null && status != LedTone.Off) {
            Box(
                Modifier.align(Alignment.TopEnd).size(11.dp).clip(CircleShape)
                    .background(p.surface).padding(2.dp).clip(CircleShape)
                    .background(when (status) {
                        LedTone.Ok -> p.success
                        LedTone.Live -> p.accent
                        LedTone.Warning -> p.warning
                        else -> p.danger
                    })
                    .then(if (statusLabel != null) Modifier.semantics { contentDescription = statusLabel } else Modifier),
            )
        }
    }
}

/**
 * The home page's shortcut chip (ShortcutChip in brief-tiles.tsx): a small card, 40dp high,
 * muted icon then the label.
 */
@Composable
fun ShortcutChip(icon: ImageVector, label: String, onClick: () -> Unit, modifier: Modifier = Modifier, hint: String? = null) {
    val p = nexusPalette()
    val shape = RoundedCornerShape(NexusRadius.xl)
    Row(
        modifier.widthIn(max = 320.dp).heightIn(min = 40.dp).clip(shape).background(p.surface)
            .border(1.dp, p.border.copy(alpha = 0.7f), shape)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = NexusSpace.md, vertical = NexusSpace.sm),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm),
    ) {
        Icon(icon, contentDescription = null, tint = p.muted, modifier = Modifier.size(16.dp))
        Column {
            Text(label, style = MaterialTheme.typography.labelLarge, color = p.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (hint != null) Text(hint, style = MaterialTheme.typography.bodySmall, color = p.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A thin rule between list rows (`border-border`). */
@Composable
fun NxDivider(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(1.dp).background(nexusPalette().border.copy(alpha = 0.7f)))
}
