package io.github.liavnegev.nexus.ui.settings

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.api.models.TimeFormat
import io.github.liavnegev.nexus.data.CALENDAR_LEADS
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.MealSlot
import io.github.liavnegev.nexus.data.NoticeType
import io.github.liavnegev.nexus.data.NotificationPrefs
import io.github.liavnegev.nexus.data.NotificationSettings
import io.github.liavnegev.nexus.data.TASK_LEADS
import io.github.liavnegev.nexus.data.TogglePref
import io.github.liavnegev.nexus.platform.NotificationAccess
import io.github.liavnegev.nexus.platform.rememberNotificationAccess
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.ui.PageTopBar
import io.github.liavnegev.nexus.ui.PullRefresh
import io.github.liavnegev.nexus.ui.SettingsCard
import io.github.liavnegev.nexus.ui.SkeletonKind
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxDivider
import io.github.liavnegev.nexus.ui.kit.NxSwitch
import io.github.liavnegev.nexus.ui.modules.m1.M1Dropdown
import io.github.liavnegev.nexus.ui.modules.m1.M1TimePickerDialog
import io.github.liavnegev.nexus.ui.modules.shared.ErrorLine
import io.github.liavnegev.nexus.ui.modules.shared.FailedBlock
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import io.github.liavnegev.nexus.ui.refreshAction
import kotlinx.datetime.LocalTime
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

/*
 * Settings > Notifications (ADR-029): what to be told about and when. The choices are the user's,
 * kept on the server; whether this phone may show anything is Android's own switch, shown on top.
 */

@Composable
fun NotificationSettingsScreen(app: AppController) {
    val doc = app.notificationSettings
    LaunchedEffect(doc) { doc?.refresh() }
    val access = rememberNotificationAccess(onAllowed = { app.notices?.sync() })
    Column(Modifier.fillMaxSize()) {
        PageTopBar(stringResource(Res.string.module_notifications), onBack = { app.back() }, titleModifier = Modifier.refreshAction(app))
        PullRefresh(app, Modifier.weight(1f)) {
            OnAppRefresh { doc?.refresh() }
            val settings = doc?.value
            if (settings == null) {
                if (doc?.loadFailed == true) Box(Modifier.padding(NexusSpace.lg)) { FailedBlock({ doc.refresh() }) }
                else LoadingSkeleton(SkeletonKind.List, Modifier.padding(NexusSpace.lg))
                return@PullRefresh
            }
            PageColumn {
                AccessCard(access)
                if (doc.saveFailed) ErrorLine(stringResource(Res.string.pref_save_failed))
                Choices(settings, access) { doc.change(settings.copy(prefs = it)) }
                SettingsCard(title = stringResource(Res.string.notifset_delay_title)) {
                    MutedText(stringResource(Res.string.notifset_delay_reminders))
                    MutedText(stringResource(Res.string.notifset_delay_alerts))
                }
            }
        }
    }
}

@Composable
private fun AccessCard(access: NotificationAccess) {
    val p = nexusPalette()
    if (access.allowed) {
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
            Icon(Lucide.CircleCheck, contentDescription = null, tint = p.success, modifier = Modifier.size(18.dp))
            MutedText(stringResource(Res.string.notifset_phone_allowed))
        }
        return
    }
    NxCard {
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            Icon(Lucide.TriangleAlert, contentDescription = null, tint = p.warning, modifier = Modifier.size(20.dp))
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(Res.string.notifset_phone_blocked), style = MaterialTheme.typography.titleSmall, color = p.text)
                MutedText(stringResource(if (access.onlyInSettings) Res.string.notifset_phone_blocked_settings else Res.string.notifset_phone_blocked_ask))
            }
        }
        NxButton(
            stringResource(if (access.onlyInSettings) Res.string.notifset_open_settings else Res.string.notifset_allow),
            onClick = access::request, fullWidth = true, needsServer = false,
        )
    }
}

@Composable
private fun ColumnScope.Choices(settings: NotificationSettings, access: NotificationAccess, onChange: (NotificationPrefs) -> Unit) {
    val prefs = settings.prefs
    val on = prefs.enabled
    /** Turning something on is the moment to ask for the phone's permission. */
    fun turn(next: NotificationPrefs, on: Boolean) { onChange(next); if (on && !access.allowed) access.request() }

    NxCard {
        SwitchRow(stringResource(Res.string.notifset_all), stringResource(Res.string.notifset_all_desc), on, true) { turn(prefs.copy(enabled = it), it) }
    }

    @Composable
    fun type(type: NoticeType, title: StringResource, description: String?, checked: Boolean, set: (Boolean) -> NotificationPrefs) {
        val available = settings.available(type)
        SwitchRow(stringResource(title), if (available) description else reason(settings.unavailable[type.id]), checked && available, on && available) { turn(set(it), it) }
    }

    NxCard {
        type(NoticeType.MEALS, Res.string.notifset_meals, stringResource(Res.string.notifset_meals_desc), prefs.meals.enabled) { prefs.copy(meals = prefs.meals.copy(enabled = it)) }
        if (prefs.meals.enabled && settings.available(NoticeType.MEALS)) {
            NxDivider()
            MealSlot.entries.forEach { slot ->
                val time = prefs.meals.times[slot.id]
                fun set(next: String?) = prefs.copy(meals = prefs.meals.copy(times = prefs.meals.times + (slot.id to next)))
                MealRow(slot, time, on, onTime = { onChange(set(it)) }, onToggle = { turn(set(if (it) slot.suggested else null), it) })
            }
        }
    }

    NxCard {
        type(NoticeType.CALENDAR, Res.string.notifset_calendar, stringResource(Res.string.notifset_calendar_desc), prefs.calendar.enabled) { prefs.copy(calendar = prefs.calendar.copy(enabled = it)) }
        if (prefs.calendar.enabled && settings.available(NoticeType.CALENDAR)) {
            NxDivider()
            Labeled(Res.string.notifset_lead) {
                M1Dropdown(calendarLead(prefs.calendar.leadMinutes), CALENDAR_LEADS.map { "$it" to calendarLead(it) }, { onChange(prefs.copy(calendar = prefs.calendar.copy(leadMinutes = it.toInt()))) }, enabled = on)
            }
        }
    }

    NxCard {
        type(NoticeType.TASKS, Res.string.notifset_tasks, stringResource(Res.string.notifset_tasks_desc), prefs.tasks.enabled) { prefs.copy(tasks = prefs.tasks.copy(enabled = it)) }
        if (prefs.tasks.enabled && settings.available(NoticeType.TASKS)) {
            NxDivider()
            Labeled(Res.string.notifset_lead) {
                M1Dropdown(taskLead(prefs.tasks.daysBefore), TASK_LEADS.map { "$it" to taskLead(it) }, { onChange(prefs.copy(tasks = prefs.tasks.copy(daysBefore = it.toInt()))) }, enabled = on)
            }
            Labeled(Res.string.notifset_time) {
                TimeButton(prefs.tasks.time, on) { onChange(prefs.copy(tasks = prefs.tasks.copy(time = it))) }
            }
            MutedText(stringResource(Res.string.notifset_task_note))
        }
    }

    SettingsCard(title = stringResource(Res.string.notifset_server)) {
        type(NoticeType.SERVER_CONTAINERS, Res.string.notifset_containers, stringResource(Res.string.notifset_containers_desc), prefs.serverContainers.enabled) { prefs.copy(serverContainers = TogglePref(it)) }
        type(NoticeType.SERVER_DISK, Res.string.notifset_disk, stringResource(Res.string.notifset_disk_desc), prefs.serverDisk.enabled) { prefs.copy(serverDisk = TogglePref(it)) }
    }
    SettingsCard(title = stringResource(Res.string.notifset_printer)) {
        type(NoticeType.PRINTER_FINISHED, Res.string.notifset_print_finished, stringResource(Res.string.notifset_print_finished_desc), prefs.printerFinished.enabled) { prefs.copy(printerFinished = TogglePref(it)) }
        type(NoticeType.PRINTER_FAILED, Res.string.notifset_print_failed, stringResource(Res.string.notifset_print_failed_desc), prefs.printerFailed.enabled) { prefs.copy(printerFailed = TogglePref(it)) }
    }
}

@Composable
private fun reason(code: String?): String = stringResource(
    when (code) {
        "admin_only" -> Res.string.notifset_reason_admin_only
        "google_not_connected" -> Res.string.notifset_reason_google_not_connected
        "printer_not_connected" -> Res.string.notifset_reason_printer_not_connected
        else -> Res.string.notifset_reason_other
    },
)

@Composable
private fun calendarLead(minutes: Int): String = when {
    minutes == 0 -> stringResource(Res.string.notifset_lead_start)
    minutes < 60 -> stringResource(Res.string.notifset_lead_minutes, minutes)
    minutes == 60 -> stringResource(Res.string.notifset_lead_hour)
    minutes == 120 -> stringResource(Res.string.notifset_lead_two_hours)
    minutes < 1440 -> stringResource(Res.string.notifset_lead_hours, minutes / 60)
    else -> stringResource(Res.string.notifset_lead_day)
}

@Composable
private fun taskLead(days: Int): String = when (days) {
    0 -> stringResource(Res.string.notifset_lead_due)
    1 -> stringResource(Res.string.notifset_lead_day)
    2 -> stringResource(Res.string.notifset_lead_two_days)
    7 -> stringResource(Res.string.notifset_lead_week)
    else -> stringResource(Res.string.notifset_lead_days, days)
}

/** The whole row is the switch, so it is easy to hit and is read out as one thing. */
@Composable
private fun SwitchRow(title: String, description: String?, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    val p = nexusPalette()
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(checked, enabled = enabled, role = Role.Switch, onValueChange = onChange),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md),
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, color = if (enabled) p.text else p.muted)
            if (description != null) MutedText(description)
        }
        NxSwitch(checked, null, enabled = enabled)
    }
}

@Composable
private fun Labeled(label: StringResource, content: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(stringResource(label), style = MaterialTheme.typography.bodyMedium, color = nexusPalette().muted, modifier = Modifier.weight(0.3f))
        Box(Modifier.weight(0.7f)) { content() }
    }
}

@Composable
private fun MealRow(slot: MealSlot, time: String?, enabled: Boolean, onTime: (String) -> Unit, onToggle: (Boolean) -> Unit) {
    val name = stringResource(
        when (slot) {
            MealSlot.BREAKFAST -> Res.string.nutrition_meal_breakfast
            MealSlot.LUNCH -> Res.string.nutrition_meal_lunch
            MealSlot.DINNER -> Res.string.nutrition_meal_dinner
            MealSlot.SNACK -> Res.string.nutrition_meal_snack
        },
    )
    val reminder = stringResource(Res.string.notifset_meal_reminder, name)
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Text(name, style = MaterialTheme.typography.bodyMedium, color = if (enabled) nexusPalette().text else nexusPalette().muted, modifier = Modifier.weight(1f))
        if (time == null) MutedText(stringResource(Res.string.notifset_no_reminder)) else TimeButton(time, enabled, name, onTime)
        NxSwitch(time != null, onToggle, Modifier.semantics { contentDescription = reminder }, enabled = enabled)
    }
}

/** A time that opens the clock when tapped, in the person's 12 or 24 hour format. */
@Composable
private fun TimeButton(time: String, enabled: Boolean, name: String? = null, onPick: (String) -> Unit) {
    val p = nexusPalette()
    val format = LocalDisplayPrefs.current.timeFormat
    val value = LocalTime.parse(time)
    var open by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(NexusRadius.lg)
    val shown = DisplayFormat.clock(value.hour, value.minute, format)
    val described = stringResource(Res.string.notifset_change_time, listOfNotNull(name, shown).joinToString(" "))
    Box(
        Modifier.clip(shape).border(1.dp, p.border, shape).clickable(enabled = enabled, role = Role.Button) { open = true }
            .semantics { contentDescription = described }
            .heightIn(min = 44.dp).padding(horizontal = NexusSpace.lg),
        contentAlignment = Alignment.Center,
    ) { Text(shown, style = MaterialTheme.typography.bodyLarge.merge(NexusNumbers), color = if (enabled) p.text else p.muted) }
    if (open) M1TimePickerDialog(value, format == TimeFormat._24H, onPick = { t -> onPick(DisplayFormat.clock(t.hour, t.minute, TimeFormat._24H)) }, onDismiss = { open = false })
}
