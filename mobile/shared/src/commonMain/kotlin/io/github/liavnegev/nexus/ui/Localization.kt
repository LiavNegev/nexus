package io.github.liavnegev.nexus.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import io.github.liavnegev.nexus.platform.applyUiLanguage

/**
 * Makes string resources follow the in-app language choice (independent of the device language)
 * and sets the layout direction to match: Hebrew = RTL. The UI below uses start/end, never
 * left/right, so everything mirrors.
 *
 * Compose resources read the platform default locale, so we set it first (platform hook) and
 * re-create the subtree when the language changes so that every string is looked up again.
 */
@Composable
fun ProvideLanguage(language: String, content: @Composable () -> Unit) {
    remember(language) { applyUiLanguage(language); language }
    key(language) {
        CompositionLocalProvider(LocalLayoutDirection provides directionFor(language), content = content)
    }
}

fun directionFor(language: String): LayoutDirection =
    if (language == "he" || language == "iw" || language == "ar" || language == "fa") LayoutDirection.Rtl else LayoutDirection.Ltr
