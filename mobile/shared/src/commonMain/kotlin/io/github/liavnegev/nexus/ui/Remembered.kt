package io.github.liavnegev.nexus.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import io.github.liavnegev.nexus.data.ViewState

/** The saved screen modes (data/ViewState.kt); null in previews: nothing is remembered then. */
val LocalViewState = staticCompositionLocalOf<ViewState?> { null }

/** The option saved under [key], or [default] when nothing is saved or it is not one of [options] any more. */
fun <T> ViewState?.choice(key: String, default: T, options: List<T>, id: (T) -> String = { it.toString() }): T {
    val saved = this?.get(key) ?: return default
    return options.firstOrNull { id(it) == saved } ?: default
}

/**
 * Like `remember { mutableStateOf(default) }` for a screen's mode (a tab, a filter, a switch), but
 * the choice is saved on the phone and is there again on the next visit and after a restart.
 * [id] must not depend on the language: it is what gets stored.
 */
@Composable
fun <T> rememberChoice(key: String, default: T, options: List<T>, id: (T) -> String = { it.toString() }): MutableState<T> {
    val views = LocalViewState.current
    return remember(views, key) {
        val state = mutableStateOf(views.choice(key, default, options, id))
        object : MutableState<T> {
            override var value: T
                get() = state.value
                set(v) { state.value = v; views?.put(key, id(v)) }
            override fun component1() = value
            override fun component2(): (T) -> Unit = { value = it }
        }
    }
}

@Composable
fun rememberFlag(key: String, default: Boolean): MutableState<Boolean> = rememberChoice(key, default, listOf(true, false))
