package io.github.liavnegev.nexus.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import io.github.liavnegev.nexus.data.ThemeChoice

/** Token colors with no Material 3 role (nutrition macros, warning, success). */
val LocalNexusPalette = compositionLocalOf { NexusLightPalette }

private fun NexusPalette.toScheme(dark: Boolean): ColorScheme {
    val onError = if (dark) bg else surface
    val base = if (dark) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary = accent, onPrimary = accentFg,
        primaryContainer = accentSoft, onPrimaryContainer = accentSoftFg,
        secondary = muted, onSecondary = surface,
        secondaryContainer = surface2, onSecondaryContainer = text,
        tertiary = warning, onTertiary = onError,
        tertiaryContainer = warningSoft, onTertiaryContainer = text,
        background = bg, onBackground = text,
        surface = surface, onSurface = text,
        surfaceVariant = surface2, onSurfaceVariant = muted,
        surfaceTint = accent,
        surfaceContainerLowest = bg, surfaceContainerLow = surface, surfaceContainer = surface,
        surfaceContainerHigh = surface2, surfaceContainerHighest = surface2,
        outline = muted, outlineVariant = border,
        error = danger, onError = onError, errorContainer = dangerSoft, onErrorContainer = text,
    )
}

private fun typography(sans: FontFamily): Typography {
    fun st(size: androidx.compose.ui.unit.TextUnit, w: FontWeight = FontWeight.Normal) = TextStyle(fontFamily = sans, fontSize = size, fontWeight = w, lineHeight = size * 1.4f)
    // Every Material role gets Heebo: a role left at its default would fall back to the system font.
    return Typography(
        displayLarge = st(36.sp, FontWeight.Bold),
        displayMedium = st(32.sp, FontWeight.Bold),
        displaySmall = st(NexusFontSize.s2xl, FontWeight.Bold),
        headlineLarge = st(NexusFontSize.s2xl, FontWeight.Bold),
        headlineMedium = st(NexusFontSize.s2xl, FontWeight.Bold),
        headlineSmall = st(24.sp, FontWeight.Bold),
        titleLarge = st(NexusFontSize.xl, FontWeight.Bold),
        titleMedium = st(NexusFontSize.lg, FontWeight.Medium),
        titleSmall = st(NexusFontSize.md, FontWeight.Medium),
        bodyLarge = st(NexusFontSize.md),
        bodyMedium = st(NexusFontSize.sm),
        bodySmall = st(NexusFontSize.xs),
        labelLarge = st(NexusFontSize.sm, FontWeight.Medium),
        labelMedium = st(NexusFontSize.xs, FontWeight.Medium),
        labelSmall = st(11.sp, FontWeight.Medium),
    )
}

@Composable
fun isDark(choice: ThemeChoice): Boolean = when (choice) {
    ThemeChoice.System -> isSystemInDarkTheme()
    ThemeChoice.Light -> false
    ThemeChoice.Dark -> true
}

@Composable
fun NexusTheme(dark: Boolean, content: @Composable () -> Unit) {
    val palette = if (dark) NexusDarkPalette else NexusLightPalette
    val fonts = rememberNexusFonts()
    CompositionLocalProvider(LocalNexusPalette provides palette, LocalNexusFonts provides fonts) {
        MaterialTheme(
            colorScheme = palette.toScheme(dark),
            typography = typography(fonts.sans),
            shapes = Shapes(
                extraSmall = RoundedCornerShape(NexusRadius.sm),
                small = RoundedCornerShape(NexusRadius.sm),
                medium = RoundedCornerShape(NexusRadius.md),
                large = RoundedCornerShape(NexusRadius.lg),
                extraLarge = RoundedCornerShape(NexusRadius.xl),
            ),
            content = content,
        )
    }
}

/**
 * Numbers (temperatures, percentages, amounts, times) in a monospace face with tabular figures,
 * so they read like an instrument and do not jump as they change (redesign brief §4).
 */
val NexusNumbers: TextStyle
    @Composable get() = TextStyle(fontFamily = LocalNexusFonts.current.mono, fontFeatureSettings = "tnum")

@Composable
@ReadOnlyComposable
fun nexusPalette(): NexusPalette = LocalNexusPalette.current

/**
 * How a Google event colorId (1 to 11) is drawn: the Nexus event colours from the tokens, as on
 * the web. No colorId, or an unknown one, is graphite (8).
 */
fun NexusPalette.eventColor(colorId: String?): Color = when (colorId) {
    "1" -> event1
    "2" -> event2
    "3" -> event3
    "4" -> event4
    "5" -> event5
    "6" -> event6
    "7" -> event7
    "9" -> event9
    "10" -> event10
    "11" -> event11
    else -> event8
}
