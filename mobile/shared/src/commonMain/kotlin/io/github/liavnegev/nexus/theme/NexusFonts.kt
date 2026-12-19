package io.github.liavnegev.nexus.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.heebo_variable
import io.github.liavnegev.nexus.resources.jetbrains_mono_variable
import io.github.liavnegev.nexus.resources.space_grotesk_variable
import org.jetbrains.compose.resources.Font

/**
 * The web panel's three typefaces (apps/web/src/app/layout.tsx), bundled as variable fonts so one
 * file serves every weight. Licences: mobile/third_party/fonts.
 */
@Immutable
data class NexusFonts(val sans: FontFamily, val mono: FontFamily, val display: FontFamily)

val LocalNexusFonts = staticCompositionLocalOf { NexusFonts(FontFamily.Default, FontFamily.Monospace, FontFamily.Default) }

private val weights = listOf(FontWeight.Normal, FontWeight.Medium, FontWeight.SemiBold, FontWeight.Bold)

@Composable
fun rememberNexusFonts(): NexusFonts = NexusFonts(
    sans = FontFamily(weights.map { Font(Res.font.heebo_variable, it) }),
    mono = FontFamily(weights.map { Font(Res.font.jetbrains_mono_variable, it) }),
    display = FontFamily(Font(Res.font.space_grotesk_variable, FontWeight.Bold), Font(Res.font.space_grotesk_variable, FontWeight.Medium)),
)

private fun hasHebrew(text: String) = text.any { it in '\u0590'..'\u05FF' }

/**
 * Text styles with no Material role, named after the web's type utilities (globals.css).
 * The display face is Space Grotesk for Latin; Hebrew has no glyphs there, and Android would fall
 * back to the system font, so Hebrew text takes Heebo instead, as `--font-display` does on the web.
 */
object NexusType {
    @Composable
    fun displayFamily(text: String): FontFamily = LocalNexusFonts.current.let { if (hasHebrew(text)) it.sans else it.display }

    /** `type-page-title`: 24sp bold, slightly tight. */
    @Composable
    fun pageTitle(text: String) = TextStyle(fontFamily = displayFamily(text), fontWeight = FontWeight.Bold, fontSize = 24.sp, lineHeight = 30.sp, letterSpacing = (-0.01).em)

    /** `type-card-title`: 16sp bold. */
    @Composable
    fun cardTitle(text: String) = TextStyle(fontFamily = displayFamily(text), fontWeight = FontWeight.Bold, fontSize = 16.sp, lineHeight = 22.sp)

    /** `type-kpi`: a big number. */
    val kpi: TextStyle
        @Composable get() = TextStyle(fontFamily = LocalNexusFonts.current.mono, fontFeatureSettings = "tnum", fontWeight = FontWeight.Bold, fontSize = 32.sp, lineHeight = 35.sp)

    /** `type-label`: 12sp medium, muted colour applied by the caller. */
    val label: TextStyle
        @Composable get() = TextStyle(fontFamily = LocalNexusFonts.current.sans, fontWeight = FontWeight.Medium, fontSize = 12.sp, lineHeight = 16.sp)
}
