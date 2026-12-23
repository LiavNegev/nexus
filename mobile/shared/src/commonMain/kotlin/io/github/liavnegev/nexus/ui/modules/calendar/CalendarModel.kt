package io.github.liavnegev.nexus.ui.modules.calendar

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.api.models.Task
import io.github.liavnegev.nexus.api.models.WeekStart
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.CalendarData
import io.github.liavnegev.nexus.data.repo.CalendarRepository
import io.github.liavnegev.nexus.data.repo.TasksRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlin.time.Clock

private val KNOWN_ERRORS = setOf("needs_auth", "read_only", "not_connected", "not_found", "google_error", "failed")

/** The error codes the page has a message for (see the web page's CalendarError). */
internal fun calendarErrorCode(e: Exception): String = when {
    e is ApiException -> if (e.code in KNOWN_ERRORS) e.code!! else "failed"
    else -> "network"
}

private class LoadedEvents(val key: String, val spans: List<CalSpan>)

/**
 * The Calendar page's state: Google connection and calendars, the events of the visible range,
 * the view and day being looked at, and (for the viewer's own calendar) open tasks with due dates.
 */
@Stable
class CalendarModel(
    private val scope: CoroutineScope,
    private val repo: CalendarRepository,
    private val tasks: TasksRepository?,
    val zone: TimeZone = TimeZone.currentSystemDefault(),
    initialView: CalView = CalView.Agenda,
    /** Told about every change of view, to remember it. */
    private val onView: (CalView) -> Unit = {},
) {
    var state by mutableStateOf<CalendarData?>(null)
        private set
    private var loadedEvents by mutableStateOf<LoadedEvents?>(null)
    var dueTasks by mutableStateOf<List<Task>>(emptyList())
        private set
    var view by mutableStateOf(initialView)
        private set
    var anchor by mutableStateOf(today())
        private set
    var selectedDay by mutableStateOf(today())
    var weekStart by mutableStateOf(WeekStart.SUNDAY)
    var error by mutableStateOf<String?>(null)
    var loadFailed by mutableStateOf(false)
        private set
    var loading by mutableStateOf(false)
        private set
    private var syncing = false
    var busy by mutableStateOf(false)
        private set
    var offlineSinceMs by mutableStateOf<Long?>(null)
        private set

    fun today(): LocalDate = Clock.System.now().toLocalDateTime(zone).date

    /** Linked and authorised: events can be read. A failed sync is retried by the server and still counts as linked. */
    val connected: Boolean get() = state?.account?.let { it.status != "needs_auth" } == true

    /** The first import after linking is still running. */
    val importing: Boolean get() = state?.account?.let { it.status == "connected" && it.lastSyncAt == null } == true

    private fun range() = CalendarLogic.visibleRange(view, anchor, weekStart)
    private fun rangeKey(r: Pair<LocalDate, LocalDate>) = "${r.first}/${r.second}"

    /** Events of the visible range; null while another range is loading. */
    val spans: List<CalSpan>? get() = loadedEvents?.takeIf { it.key == rangeKey(range()) }?.spans

    suspend fun loadState() {
        try {
            val l = repo.state()
            state = l.value
            offlineSinceMs = l.offlineSinceMs
            loadFailed = false
        } catch (e: CancellationException) {
            throw e
        } catch (e: UnauthorizedException) {
        } catch (e: Exception) {
            if (state == null) loadFailed = true
        }
    }

    suspend fun loadEvents() {
        if (!connected) return
        val r = range()
        val (from, to) = CalendarLogic.rangeInstants(r.first, r.second, zone)
        try {
            val l = repo.events(from, to)
            // An answer for a range the user has already left is dropped.
            if (rangeKey(range()) == rangeKey(r)) loadedEvents = LoadedEvents(rangeKey(r), l.value.events.mapNotNull { CalendarLogic.resolve(it, zone) })
            l.offlineSinceMs?.let { offlineSinceMs = it }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // keep what is on screen
        }
    }

    /** Open tasks with a due date from every list, for the viewer's own calendar only. */
    private suspend fun loadDue() {
        val repo = tasks ?: return
        try {
            val lists = repo.lists().value
            if (!lists.connected) { dueTasks = emptyList(); return }
            val all = lists.lists.map { repo.tasks(it.id, false).value.tasks }
            dueTasks = all.flatten().filter { it.due != null && it.status == Task.Status.NEEDS_ACTION }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // keep the old chips: a list that failed to load must not wipe them
        }
    }

    fun refresh(withTasks: Boolean = true) {
        if (loading) return
        scope.launch {
            loading = true
            try {
                loadState()
                loadEvents()
                if (withTasks) loadDue()
            } finally {
                loading = false
            }
        }
    }

    fun reloadEvents() { scope.launch { loadEvents() } }

    fun changeView(v: CalView) {
        view = v
        onView(v)
        anchor = if (v == CalView.Agenda) today() else selectedDay
        reloadEvents()
    }

    fun shift(direction: Int) {
        anchor = CalendarLogic.shiftAnchor(view, anchor, direction)
        if (view == CalView.Month) selectedDay = if (CalendarLogic.firstOfMonth(selectedDay) == CalendarLogic.firstOfMonth(anchor)) selectedDay else anchor
        reloadEvents()
    }

    fun goToday() {
        selectedDay = today()
        anchor = today()
        reloadEvents()
    }

    /** Runs a change against the API, then reloads. [onDone] gets true when it worked. */
    fun act(onDone: (Boolean) -> Unit = {}, action: suspend CalendarRepository.() -> Unit) {
        scope.launch {
            busy = true
            error = null
            var ok = true
            try {
                repo.action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
                ok = false
            } catch (e: Exception) {
                ok = false
                error = calendarErrorCode(e)
            }
            loadState()
            loadEvents()
            busy = false
            onDone(ok)
        }
    }

    /** Syncs with Google, then reloads what the page shows. */
    fun sync() {
        if (syncing) return
        syncing = true
        scope.launch {
            error = null
            try {
                state = repo.sync()
                offlineSinceMs = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
            } catch (e: Exception) {
                // Out of reach: the read below falls back to the saved data and the offline banner says so.
                if (e is ApiException) error = calendarErrorCode(e)
                loadState()
            } finally {
                syncing = false
            }
            loadEvents()
            loadDue()
        }
    }

    fun setSelected(calendarId: String, selected: Boolean) {
        scope.launch {
            error = null
            try {
                state = repo.setSelected(calendarId, selected)
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
            } catch (e: Exception) {
                error = calendarErrorCode(e)
            }
            loadEvents()
        }
    }

    fun disconnect() {
        scope.launch {
            error = null
            try {
                state = repo.disconnect()
                loadedEvents = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
            } catch (e: Exception) {
                error = calendarErrorCode(e)
            }
        }
    }

    /** Saves the owner's own OAuth client; [onSaved] runs when it worked, to continue to Google. */
    fun saveClient(clientId: String, clientSecret: String, redirectUri: String, onSaved: () -> Unit) {
        scope.launch {
            busy = true
            error = null
            try {
                state = repo.saveOAuthClient(clientId.trim(), clientSecret.trim(), redirectUri.trim())
                onSaved()
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
            } catch (e: Exception) {
                error = "save_failed"
            }
            busy = false
        }
    }
}
