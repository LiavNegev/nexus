package io.github.liavnegev.nexus.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** The meals of the day, by the server's names. [suggested] is offered when a reminder is switched on. */
enum class MealSlot(val id: String, val suggested: String) {
    BREAKFAST("breakfast", "09:00"), LUNCH("lunch", "14:00"), DINNER("dinner", "20:30"), SNACK("snack", "17:00");
    companion object { fun of(id: String?): MealSlot? = entries.firstOrNull { it.id == id } }
}

/** The values the server accepts (packages/core/src/preferences.ts); anything else is answered with 400. */
val CALENDAR_LEADS = listOf(0, 5, 10, 15, 30, 60, 120, 1440)
val TASK_LEADS = listOf(0, 1, 2, 7)

@Serializable data class TogglePref(val enabled: Boolean = true)
@Serializable data class MealPrefs(val enabled: Boolean = false, val times: Map<String, String?> = emptyMap())
@Serializable data class CalendarPrefs(val enabled: Boolean = false, val leadMinutes: Int = 15)
@Serializable data class TaskPrefs(val enabled: Boolean = false, val daysBefore: Int = 0, val time: String = "09:00")

@Serializable
data class NotificationPrefs(
    val enabled: Boolean = true,
    val meals: MealPrefs = MealPrefs(),
    val calendar: CalendarPrefs = CalendarPrefs(),
    val tasks: TaskPrefs = TaskPrefs(),
    val serverContainers: TogglePref = TogglePref(),
    val serverDisk: TogglePref = TogglePref(),
    val printerFinished: TogglePref = TogglePref(),
    val printerFailed: TogglePref = TogglePref(),
)

enum class NoticeType(val id: String) {
    MEALS("meals"), CALENDAR("calendar"), TASKS("tasks"),
    SERVER_CONTAINERS("serverContainers"), SERVER_DISK("serverDisk"),
    PRINTER_FINISHED("printerFinished"), PRINTER_FAILED("printerFailed"),
}

/** The answer of /me/notifications. [unknown] is what a newer server added: it is sent back as it came, so saving here does not reset it. */
data class NotificationSettings(
    val prefs: NotificationPrefs,
    /** Types that cannot work now, and why (admin_only, google_not_connected, printer_not_connected). */
    val unavailable: Map<String, String?> = emptyMap(),
    private val unknown: JsonObject = JsonObject(emptyMap()),
) {
    fun available(type: NoticeType) = type.id !in unavailable

    /** The PUT body: the whole document, nulls included (null = no reminder for that meal). */
    fun body(): JsonObject = JsonObject(unknown + FULL.encodeToJsonElement(prefs).jsonObject)

    companion object {
        private val FULL = Json { encodeDefaults = true; ignoreUnknownKeys = true }

        fun fromJson(json: JsonObject): NotificationSettings {
            val prefs = json.getValue("prefs").jsonObject
            val known = FULL.encodeToJsonElement(NotificationPrefs()).jsonObject.keys
            return NotificationSettings(
                prefs = FULL.decodeFromJsonElement(prefs),
                unavailable = (json["sources"] as? JsonObject).orEmpty()
                    .filterValues { it.jsonObject["available"]?.jsonPrimitive?.contentOrNull == "false" }
                    .mapValues { (_, v) -> v.jsonObject["reason"]?.jsonPrimitive?.contentOrNull },
                unknown = JsonObject(prefs.filterKeys { it !in known }),
            )
        }
    }
}
