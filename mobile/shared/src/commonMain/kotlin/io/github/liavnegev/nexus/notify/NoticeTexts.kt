package io.github.liavnegev.nexus.notify

import androidx.compose.runtime.Composable
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.DisplayPrefs
import io.github.liavnegev.nexus.data.MealSlot
import io.github.liavnegev.nexus.data.repo.paramCount
import io.github.liavnegev.nexus.data.repo.paramText
import io.github.liavnegev.nexus.resources.*
import kotlinx.datetime.DatePeriod
import kotlinx.datetime.TimeZone
import kotlinx.datetime.plus
import kotlinx.datetime.toLocalDateTime
import kotlinx.serialization.json.JsonElement
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.getString
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Instant

/** A sentence before it has a language, so the notifications page and the phone's shade share one list of kinds. */
data class NoticeLine(val text: StringResource, val args: List<Any> = emptyList())

// An argument can itself be a translated text: Google allows events and tasks without a title.
@Composable
fun noticeText(line: NoticeLine): String = stringResource(line.text, *line.args.map { if (it is StringResource) stringResource(it) else it }.toTypedArray())
suspend fun noticeString(line: NoticeLine): String = getString(line.text, *line.args.map { if (it is StringResource) getString(it) else it }.toTypedArray())

/** The whole notification in one sentence. Null = a kind this version does not know. */
fun noticeLine(kind: String, params: Map<String, JsonElement>, display: DisplayPrefs, now: Instant, zone: TimeZone = TimeZone.currentSystemDefault()): NoticeLine? {
    val name = paramText(params, "name")
    val names = paramText(params, "names")
    val title = paramText(params, "title")
    val task: Any = title.ifEmpty { null } ?: Res.string.notif_unnamed_task
    val count = paramCount(params)
    return when (kind) {
        "system.welcome" -> NoticeLine(Res.string.notif_system_welcome)
        "server.containerExited" -> NoticeLine(Res.string.notif_server_container_exited, listOf(name, paramText(params, "code")))
        "server.containerOom" -> NoticeLine(Res.string.notif_server_container_oom, listOf(name))
        "server.containerRestartLoop" -> NoticeLine(Res.string.notif_server_container_restart_loop, listOf(name, count))
        "server.containerUnhealthy" -> NoticeLine(Res.string.notif_server_container_unhealthy, listOf(name))
        "server.diskNotMounted" -> NoticeLine(Res.string.notif_server_disk_not_mounted, listOf(paramText(params, "label")))
        "server.diskFull" -> NoticeLine(Res.string.notif_server_disk_full, listOf(paramText(params, "label"), paramText(params, "pct")))
        "server.imageUpdates" -> if (count == 1) NoticeLine(Res.string.notif_server_image_updates_one, listOf(names)) else NoticeLine(Res.string.notif_server_image_updates_other, listOf(count, names))
        "shopping.itemsDue" -> if (count == 1) NoticeLine(Res.string.notif_shopping_items_due_one, listOf(names)) else NoticeLine(Res.string.notif_shopping_items_due_other, listOf(count, names))
        "finance.syncFailed" -> NoticeLine(Res.string.notif_finance_sync_failed, listOf(name))
        "apps.installDone" -> NoticeLine(Res.string.notif_apps_install_done, listOf(name))
        "apps.updateDone" -> NoticeLine(Res.string.notif_apps_update_done, listOf(name))
        "apps.uninstallDone" -> NoticeLine(Res.string.notif_apps_uninstall_done, listOf(name))
        "apps.jobFailed" -> NoticeLine(
            when (paramText(params, "action")) {
                "install" -> Res.string.notif_apps_job_failed_install
                "update" -> Res.string.notif_apps_job_failed_update
                "uninstall" -> Res.string.notif_apps_job_failed_uninstall
                "start" -> Res.string.notif_apps_job_failed_start
                "stop" -> Res.string.notif_apps_job_failed_stop
                "restart" -> Res.string.notif_apps_job_failed_restart
                else -> Res.string.notif_apps_job_failed_other
            },
            listOf(name),
        )
        "nutrition.mealReminder" -> mealTitle(params)
        "calendar.eventSoon" -> eventTime(params, display, now, zone)?.let { t ->
            NoticeLine(if (t.day == EventDay.Today) Res.string.notif_event_line else Res.string.notif_event_line_date, listOf(title.ifEmpty { null } ?: Res.string.notif_unnamed_event, if (t.day == EventDay.Today) t.clock else t.dateTime))
        }
        "tasks.due" -> when (val days = paramCount(params, "daysBefore")) {
            0 -> NoticeLine(Res.string.notif_task_line_today, listOf(task))
            1 -> NoticeLine(Res.string.notif_task_line_tomorrow, listOf(task))
            else -> NoticeLine(Res.string.notif_task_line_days, listOf(days, task))
        }
        "printer.finished" -> NoticeLine(Res.string.notif_printer_finished, listOf(name.ifEmpty { null } ?: Res.string.notif_unnamed_print))
        "printer.failed" -> NoticeLine(Res.string.notif_printer_failed, listOf(name.ifEmpty { null } ?: Res.string.notif_unnamed_print))
        else -> null
    }
}

/** The shade shows a bold title and a text. A reminder's title is what it is about; an alert's is where it comes from. */
data class ShadeText(val title: NoticeTitle, val text: NoticeLine)
sealed interface NoticeTitle {
    data class Plain(val text: String) : NoticeTitle
    data class Line(val line: NoticeLine) : NoticeTitle
}

fun shadeText(kind: String, params: Map<String, JsonElement>, display: DisplayPrefs, now: Instant, zone: TimeZone = TimeZone.currentSystemDefault()): ShadeText {
    val title = paramText(params, "title")
    when (kind) {
        "nutrition.mealReminder" -> return ShadeText(NoticeTitle.Line(mealTitle(params)), NoticeLine(Res.string.notif_meal_text))
        "calendar.eventSoon" -> eventTime(params, display, now, zone)?.let { t ->
            return ShadeText(named(title, Res.string.notif_unnamed_event), when (t.day) {
                EventDay.Today -> NoticeLine(Res.string.notif_event_text, listOf(t.clock))
                EventDay.Tomorrow -> NoticeLine(Res.string.notif_event_text_tomorrow, listOf(t.clock))
                EventDay.Other -> NoticeLine(Res.string.notif_event_text_date, listOf(t.dateTime))
            })
        }
        "tasks.due" -> return ShadeText(named(title, Res.string.notif_unnamed_task), when (val days = paramCount(params, "daysBefore")) {
            0 -> NoticeLine(Res.string.notif_task_text_today)
            1 -> NoticeLine(Res.string.notif_task_text_tomorrow)
            else -> NoticeLine(Res.string.notif_task_text_days, listOf(days))
        })
    }
    val source = when (kind.substringBefore('.')) {
        "server" -> Res.string.module_server
        "apps" -> Res.string.module_apps
        "printer" -> Res.string.module_printer
        "shopping" -> Res.string.module_shopping
        "finance" -> Res.string.module_finance
        "nutrition" -> Res.string.module_nutrition
        "calendar" -> Res.string.module_calendar
        "tasks" -> Res.string.module_tasks
        else -> null
    }
    return ShadeText(
        source?.let { NoticeTitle.Line(NoticeLine(it)) } ?: NoticeTitle.Plain("Nexus"),
        noticeLine(kind, params, display, now, zone) ?: NoticeLine(Res.string.notif_unknown),
    )
}

private fun named(title: String, unnamed: StringResource): NoticeTitle = if (title.isEmpty()) NoticeTitle.Line(NoticeLine(unnamed)) else NoticeTitle.Plain(title)

/** Texts ready to show, in the language the app's resources use now. */
suspend fun shadeStrings(notice: Notice, display: DisplayPrefs, now: Instant): Pair<String, String> {
    val s = shadeText(notice.kind, notice.params, display, now)
    return when (val t = s.title) { is NoticeTitle.Plain -> t.text; is NoticeTitle.Line -> noticeString(t.line) } to noticeString(s.text)
}

/** Android's notification categories: each can be silenced by itself in the phone's settings. */
enum class NoticeChannel(val id: String, val label: StringResource, val description: StringResource) {
    REMINDERS("reminders", Res.string.notif_channel_reminders, Res.string.notif_channel_reminders_desc),
    SERVER("server", Res.string.notif_channel_server, Res.string.notif_channel_server_desc),
    PRINTER("printer", Res.string.notif_channel_printer, Res.string.notif_channel_printer_desc),
    OTHER("other", Res.string.notif_channel_other, Res.string.notif_channel_other_desc);

    suspend fun name(): String = getString(label)
    suspend fun about(): String = getString(description)

    companion object {
        fun of(kind: String): NoticeChannel = when {
            isReminder(kind) -> REMINDERS
            kind.startsWith("server.") || kind.startsWith("apps.") -> SERVER
            kind.startsWith("printer.") -> PRINTER
            else -> OTHER
        }
    }
}

private fun mealTitle(params: Map<String, JsonElement>) = NoticeLine(
    when (MealSlot.of(paramText(params, "meal"))) {
        MealSlot.BREAKFAST -> Res.string.notif_meal_title_breakfast
        MealSlot.LUNCH -> Res.string.notif_meal_title_lunch
        MealSlot.DINNER -> Res.string.notif_meal_title_dinner
        else -> Res.string.notif_meal_title_snack
    },
)

private enum class EventDay { Today, Tomorrow, Other }
private class EventTime(val day: EventDay, val clock: String, val dateTime: String)

/** The start in the person's own format. The day counts from [now], so a reminder read late still says the right thing. */
private fun eventTime(params: Map<String, JsonElement>, display: DisplayPrefs, now: Instant, zone: TimeZone): EventTime? {
    val at = parseMs(paramText(params, "at"))?.let { Instant.fromEpochMilliseconds(it) } ?: return null
    val today = now.toLocalDateTime(zone).date
    val day = when (at.toLocalDateTime(zone).date) {
        today -> EventDay.Today
        today.plus(DatePeriod(days = 1)) -> EventDay.Tomorrow
        else -> EventDay.Other
    }
    return EventTime(day, DisplayFormat.clock(at, display, zone), DisplayFormat.dateTime(at, display, zone))
}
