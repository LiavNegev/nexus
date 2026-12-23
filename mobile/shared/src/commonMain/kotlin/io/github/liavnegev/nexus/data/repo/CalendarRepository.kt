package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import io.ktor.http.HttpMethod
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/** The Google connection of the calendar's owner. `status`: connected | needs_auth | error. */
@Serializable
data class CalAccount(
    val status: String = "connected",
    val lastError: String? = null,
    val lastSyncAt: String? = null,
    val redirectUri: String = "",
    val serverClient: Boolean = false,
)

@Serializable
data class CalServerClient(val configured: Boolean = false, val redirectUri: String? = null)

@Serializable
data class CalCalendar(
    val id: String,
    val name: String,
    val color: String? = null,
    val isPrimary: Boolean = false,
    val writable: Boolean = false,
    val selected: Boolean = true,
)

@Serializable
data class CalendarData(
    val account: CalAccount? = null,
    val calendars: List<CalCalendar> = emptyList(),
    val serverClient: CalServerClient = CalServerClient(),
)

/**
 * An event as the server sends it (apps/web `EventView`): `start`/`end` are ISO instants, all-day
 * events carry `startDate`/`endDate` (end exclusive). The contract names the instants
 * `startAt`/`endAt`; both are read so either server version works.
 */
@Serializable
data class CalEvent(
    val id: String,
    val calendarId: String,
    val title: String = "",
    val description: String? = null,
    val location: String? = null,
    val allDay: Boolean = false,
    val start: String? = null,
    val end: String? = null,
    val startAt: String? = null,
    val endAt: String? = null,
    val startDate: String? = null,
    val endDate: String? = null,
    val recurring: Boolean = false,
    val recurringEventId: String? = null,
    val colorId: String? = null,
) {
    val startIso: String? get() = start ?: startAt
    val endIso: String? get() = end ?: endAt
    val isRecurring: Boolean get() = recurring || recurringEventId != null
}

@Serializable
data class CalEvents(val events: List<CalEvent> = emptyList())

/** Calendar calls for one instance (`null` = the user's own). */
class CalendarRepository(private val repo: Repository, private val instance: String?) {
    private val raw = M1Raw(repo)
    private val key get() = instance ?: "own"

    suspend fun state(): Loaded<CalendarData> =
        repo.cached("calendar.state.$key", CalendarData.serializer()) { raw.send(HttpMethod.Get, "/calendar", instance) }

    /** Events overlapping [from, to) (ISO instants). */
    suspend fun events(from: String, to: String): Loaded<CalEvents> =
        repo.cached("calendar.events.$key.$from.$to", CalEvents.serializer()) {
            raw.send(HttpMethod.Get, "/calendar/events", instance, query = mapOf("from" to from, "to" to to))
        }

    suspend fun create(body: JsonObject) {
        repo.call { raw.send<JsonObject>(HttpMethod.Post, "/calendar/events", instance, body) }
    }

    suspend fun update(id: String, body: JsonObject) {
        repo.call { raw.send<JsonObject>(HttpMethod.Patch, "/calendar/events/$id", instance, body) }
    }

    suspend fun delete(id: String, wholeSeries: Boolean) {
        repo.call { raw.send<JsonObject>(HttpMethod.Delete, "/calendar/events/$id", instance, query = mapOf("scope" to if (wholeSeries) "all" else "this")) }
    }

    /** Pulls changes from Google now. */
    suspend fun sync(): CalendarData = repo.tracked { repo.call { raw.send<CalendarData>(HttpMethod.Post, "/calendar/sync", instance) } }

    /** Shows or hides one calendar (owner only). */
    suspend fun setSelected(calendarId: String, selected: Boolean): CalendarData =
        repo.call { raw.send<CalendarData>(HttpMethod.Patch, "/calendar/calendars/$calendarId", instance, jsonOf("selected" to selected)) }

    suspend fun disconnect(): CalendarData = repo.call { raw.send<CalendarData>(HttpMethod.Delete, "/calendar/account") }

    /** Saves the owner's own Google OAuth client; the next step is the consent flow in the browser. */
    suspend fun saveOAuthClient(clientId: String, clientSecret: String, redirectUri: String): CalendarData =
        repo.call { raw.send<CalendarData>(HttpMethod.Put, "/calendar/account", null, jsonOf("clientId" to clientId, "clientSecret" to clientSecret, "redirectUri" to redirectUri)) }
}
