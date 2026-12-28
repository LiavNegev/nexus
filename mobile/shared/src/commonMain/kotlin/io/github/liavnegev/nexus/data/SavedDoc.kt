package io.github.liavnegev.nexus.data

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/**
 * One settings document the server keeps (the bottom bar, the notification settings). A change shows
 * at once and is then saved; quick changes in a row are saved one after the other and only the
 * newest counts. A save that fails puts back what the server has, so the screen never shows a choice
 * that was not kept. It lives in AppController, not in a screen, so leaving the page does not stop a save.
 */
class SavedDoc<T : Any>(
    private val scope: CoroutineScope,
    initial: T?,
    private val load: suspend () -> T,
    private val save: suspend (T) -> T,
    /** The server confirmed this value; [saved] = it was changed here just now. */
    private val onServer: (value: T, saved: Boolean) -> Unit = { _, _ -> },
) {
    var value: T? by mutableStateOf(initial)
        private set
    var loadFailed by mutableStateOf(false)
        private set
    var saveFailed by mutableStateOf(false)
        private set
    /** An older server that does not have these settings (404). Null = not known yet. */
    var supported: Boolean? by mutableStateOf(null)
        private set

    private var onServerNow: T? = initial
    private var pending: T? = null
    private var saver: Job? = null
    private var loader: Job? = null
    private var changes = 0

    fun refresh() {
        if (loader?.isActive == true || saver?.isActive == true) return
        loader = scope.launch {
            val before = changes
            try {
                val v = load()
                supported = true
                loadFailed = false
                // Changed here while the answer was on its way: it is already out of date.
                if (changes == before) { onServerNow = v; value = v; onServer(v, false) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (e is ApiException && e.status == 404) supported = false
                loadFailed = true
            }
        }
    }

    fun change(next: T) {
        if (next == value) return
        changes++
        value = next
        pending = next
        saveFailed = false
        if (saver?.isActive == true) return
        saver = scope.launch {
            while (true) {
                val sending = pending ?: break
                pending = null
                try {
                    val v = save(sending)
                    onServerNow = v
                    onServer(v, true)
                    if (pending == null) value = v
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    pending = null
                    value = onServerNow
                    saveFailed = true
                }
            }
        }
    }

    fun close() { loader?.cancel(); saver?.cancel() }
}
