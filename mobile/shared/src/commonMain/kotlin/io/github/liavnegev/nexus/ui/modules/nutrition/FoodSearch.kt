package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.data.repo.FoodHit
import io.github.liavnegev.nexus.data.repo.FoodPage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Search on the server, a page at a time (the whole database never comes to the phone). Typing
 * waits [DEBOUNCE_MS] and drops the request before it; only the newest one may change the list.
 */
class FoodSearch(private val scope: CoroutineScope, private val fetch: suspend (query: String, offset: Int) -> FoodPage) {
    var query by mutableStateOf("")
        private set
    var items: List<FoodHit> by mutableStateOf(emptyList())
        private set
    var total by mutableStateOf(0)
        private set
    /** The first page is on its way (typed, not answered yet). */
    var loading by mutableStateOf(false)
        private set
    var loadingMore by mutableStateOf(false)
        private set
    /** The last request failed; [retry] sends it again. */
    var failed by mutableStateOf(false)
        private set
    /** Counts the lists shown (a first page, or an emptied search), so the screen can go back to the top. */
    var shown by mutableStateOf(0)
        private set
    private var next: Int? = null
    private var job: Job? = null
    private var latest = 0

    fun type(text: String) {
        val before = query.trim()
        query = text
        if (text.trim() != before) first(DEBOUNCE_MS)
    }

    fun retry() { if (items.isEmpty()) first(0) else { failed = false; more() } }

    /** The next page; called when the end of the list comes near. */
    fun more() {
        val offset = next ?: return
        if (loading || loadingMore || failed) return
        loadingMore = true
        run(0) { q -> fetch(q, offset).also { page -> items = (items + page.items).distinctBy(::idOf) } }
    }

    private fun first(wait: Long) {
        next = null
        failed = false
        loadingMore = false
        if (query.isBlank()) {
            latest++
            job?.cancel()
            loading = false; items = emptyList(); total = 0; shown++
            return
        }
        loading = true
        run(wait) { q -> fetch(q, 0).also { page -> items = page.items; shown++ } }
    }

    private fun run(wait: Long, load: suspend (String) -> FoodPage) {
        val request = ++latest
        val q = query.trim()
        job?.cancel()
        job = scope.launch {
            try {
                if (wait > 0) delay(wait)
                val page = load(q)
                total = page.total
                next = page.nextOffset
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // A cancelled request may surface as a network error; it says nothing about the new one.
                if (request == latest) {
                    failed = true
                    if (loading) { items = emptyList(); total = 0 }
                }
            } finally {
                if (request == latest) { loading = false; loadingMore = false }
            }
        }
    }

    /** A food saved between two pages shifts them by one, and a list may not show the same row twice. */
    private fun idOf(hit: FoodHit) = when (hit) { is FoodHit.Mine -> "m" + hit.food.id; is FoodHit.Base -> "s" + hit.food.id; is FoodHit.Meal -> "r" + hit.meal.id }

    companion object { const val DEBOUNCE_MS = 250L }
}
