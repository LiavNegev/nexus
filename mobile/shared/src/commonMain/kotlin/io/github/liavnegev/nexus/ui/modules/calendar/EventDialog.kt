@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package io.github.liavnegev.nexus.ui.modules.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.api.models.TimeFormat
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.repo.CalCalendar
import io.github.liavnegev.nexus.data.repo.jsonOf
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.calendar_err_needs_auth
import io.github.liavnegev.nexus.resources.calendar_err_read_only
import io.github.liavnegev.nexus.resources.calendar_err_not_connected
import io.github.liavnegev.nexus.resources.calendar_err_not_found
import io.github.liavnegev.nexus.resources.calendar_err_google_error
import io.github.liavnegev.nexus.resources.calendar_err_network
import io.github.liavnegev.nexus.resources.calendar_err_save_failed
import io.github.liavnegev.nexus.resources.calendar_err_failed
import io.github.liavnegev.nexus.resources.m1_close
import io.github.liavnegev.nexus.resources.calendar_all_day
import io.github.liavnegev.nexus.resources.calendar_calendar
import io.github.liavnegev.nexus.resources.calendar_color
import io.github.liavnegev.nexus.resources.calendar_color_1
import io.github.liavnegev.nexus.resources.calendar_color_10
import io.github.liavnegev.nexus.resources.calendar_color_11
import io.github.liavnegev.nexus.resources.calendar_color_2
import io.github.liavnegev.nexus.resources.calendar_color_3
import io.github.liavnegev.nexus.resources.calendar_color_4
import io.github.liavnegev.nexus.resources.calendar_color_5
import io.github.liavnegev.nexus.resources.calendar_color_6
import io.github.liavnegev.nexus.resources.calendar_color_7
import io.github.liavnegev.nexus.resources.calendar_color_8
import io.github.liavnegev.nexus.resources.calendar_color_9
import io.github.liavnegev.nexus.resources.calendar_color_default
import io.github.liavnegev.nexus.resources.calendar_delete
import io.github.liavnegev.nexus.resources.calendar_delete_confirm
import io.github.liavnegev.nexus.resources.calendar_description
import io.github.liavnegev.nexus.resources.calendar_edit_event
import io.github.liavnegev.nexus.resources.calendar_end
import io.github.liavnegev.nexus.resources.calendar_err_dates
import io.github.liavnegev.nexus.resources.calendar_event_details
import io.github.liavnegev.nexus.resources.calendar_location
import io.github.liavnegev.nexus.resources.calendar_new_event
import io.github.liavnegev.nexus.resources.calendar_recur_daily
import io.github.liavnegev.nexus.resources.calendar_recur_monthly
import io.github.liavnegev.nexus.resources.calendar_recur_none
import io.github.liavnegev.nexus.resources.calendar_recur_weekly
import io.github.liavnegev.nexus.resources.calendar_recur_yearly
import io.github.liavnegev.nexus.resources.calendar_repeat
import io.github.liavnegev.nexus.resources.calendar_repeats
import io.github.liavnegev.nexus.resources.calendar_scope_all
import io.github.liavnegev.nexus.resources.calendar_scope_all_hint
import io.github.liavnegev.nexus.resources.calendar_scope_this
import io.github.liavnegev.nexus.resources.calendar_scope_title
import io.github.liavnegev.nexus.resources.calendar_start
import io.github.liavnegev.nexus.resources.calendar_title_label
import io.github.liavnegev.nexus.resources.m1_cancel
import io.github.liavnegev.nexus.resources.m1_close
import io.github.liavnegev.nexus.resources.m1_save
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.eventColor
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.modules.m1.M1Confirm
import io.github.liavnegev.nexus.ui.modules.m1.M1DatePickerDialog
import io.github.liavnegev.nexus.ui.modules.m1.M1Dropdown
import io.github.liavnegev.nexus.ui.modules.m1.M1ErrorBanner
import io.github.liavnegev.nexus.ui.modules.m1.M1TimePickerDialog
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlinx.datetime.daysUntil
import kotlinx.datetime.toInstant
import kotlinx.datetime.toLocalDateTime
import kotlin.time.Duration.Companion.hours
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

/** What the event dialog opens on: a new event starting at [start], or an existing one. */
sealed interface EventTarget {
    data class New(val start: LocalDateTime, val allDay: Boolean) : EventTarget
    data class Edit(val span: CalSpan) : EventTarget
}

private val COLOR_NAMES: Map<String, StringResource> = mapOf(
    "1" to Res.string.calendar_color_1, "2" to Res.string.calendar_color_2, "3" to Res.string.calendar_color_3, "4" to Res.string.calendar_color_4,
    "5" to Res.string.calendar_color_5, "6" to Res.string.calendar_color_6, "7" to Res.string.calendar_color_7, "8" to Res.string.calendar_color_8,
    "9" to Res.string.calendar_color_9, "10" to Res.string.calendar_color_10, "11" to Res.string.calendar_color_11,
)

private val RECURRENCE: List<Pair<String, StringResource>> = listOf(
    "none" to Res.string.calendar_recur_none, "daily" to Res.string.calendar_recur_daily, "weekly" to Res.string.calendar_recur_weekly,
    "monthly" to Res.string.calendar_recur_monthly, "yearly" to Res.string.calendar_recur_yearly,
)

@Composable
fun calendarErrorText(code: String): String = stringResource(
    when (code) {
        "dates" -> Res.string.calendar_err_dates
        "needs_auth" -> Res.string.calendar_err_needs_auth
        "read_only" -> Res.string.calendar_err_read_only
        "not_connected" -> Res.string.calendar_err_not_connected
        "not_found" -> Res.string.calendar_err_not_found
        "google_error" -> Res.string.calendar_err_google_error
        "network" -> Res.string.calendar_err_network
        "save_failed" -> Res.string.calendar_err_save_failed
        else -> Res.string.calendar_err_failed
    },
)

@Composable
private fun dateLabel(d: LocalDate) = DisplayFormat.numericDate(d, LocalDisplayPrefs.current.dateFormat, withYear = true)

@Composable
private fun timeLabel(t: LocalTime) = DisplayFormat.clock(t.hour, t.minute, LocalDisplayPrefs.current.timeFormat)

/** Create, edit, view and delete one event. A read-only calendar shows the details only. */
@Composable
fun EventDialog(
    target: EventTarget,
    calendars: List<CalCalendar>,
    canEdit: Boolean,
    model: CalendarModel,
    onClose: () -> Unit,
) {
    val editing = (target as? EventTarget.Edit)?.span
    val event = editing?.event
    val writable = calendars.filter { it.writable }
    val ownCalendar = event?.let { e -> calendars.firstOrNull { it.id == e.calendarId } }
    val readOnly = !canEdit || (if (editing != null) ownCalendar?.writable != true else writable.isEmpty())
    val zone = model.zone
    val title = rememberEventTitle()

    val initialStart: LocalDateTime = editing?.start ?: (target as EventTarget.New).start
    // The form shows the last day of an all-day event; storage uses the day after it.
    val initialEnd: LocalDateTime = when {
        editing == null -> (initialStart.toInstant(zone) + 1.hours).toLocalDateTime(zone)
        editing.event.allDay -> LocalDateTime(CalendarLogic.lastDay(editing), LocalTime(0, 0))
        else -> editing.end
    }

    var titleText by remember { mutableStateOf(if (editing != null && readOnly) title(event!!.title) else event?.title ?: "") }
    var allDay by remember { mutableStateOf(editing?.event?.allDay ?: (target as? EventTarget.New)?.allDay ?: false) }
    var scopeAll by remember { mutableStateOf(false) }
    var colorId by remember { mutableStateOf(event?.colorId) }
    var calendarId by remember { mutableStateOf(writable.firstOrNull { it.isPrimary }?.id ?: writable.firstOrNull()?.id) }
    var startDate by remember { mutableStateOf(initialStart.date) }
    var startTime by remember { mutableStateOf(initialStart.time) }
    var endDate by remember { mutableStateOf(initialEnd.date) }
    var endTime by remember { mutableStateOf(initialEnd.time) }
    var recurrence by remember { mutableStateOf("none") }
    var location by remember { mutableStateOf(event?.location ?: "") }
    var description by remember { mutableStateOf(event?.description ?: "") }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmDelete by remember { mutableStateOf(false) }
    var picker by remember { mutableStateOf<String?>(null) } // startDate | startTime | endDate | endTime
    val wholeSeries = event?.isRecurring == true && scopeAll
    val locked = readOnly || wholeSeries
    val is24 = LocalDisplayPrefs.current.timeFormat == TimeFormat._24H

    fun save() {
        val body = run {
            val s: String
            val e: String
            if (allDay) {
                s = startDate.toString()
                e = CalendarLogic.addDays(endDate, 1).toString()
                if (e <= s) { error = "dates"; return }
            } else {
                val a = LocalDateTime(startDate, startTime)
                val b = LocalDateTime(endDate, endTime)
                if (b <= a) { error = "dates"; return }
                s = a.toInstant(zone).toString()
                e = b.toInstant(zone).toString()
            }
            val base = mutableListOf<Pair<String, Any?>>(
                "title" to titleText.trim(), "location" to location.trim().ifEmpty { null },
                "description" to description.trim().ifEmpty { null }, "allDay" to allDay, "start" to s, "end" to e,
            )
            if (editing != null) {
                base += "colorId" to colorId
                base += "scope" to if (scopeAll) "all" else "this"
            } else {
                base += "calendarId" to calendarId
                base += "recurrence" to recurrence
                if (colorId != null) base += "colorId" to colorId
            }
            jsonOf(*base.toTypedArray())
        }
        error = null
        model.act(onDone = { ok -> if (ok) onClose() }) { if (editing != null) update(event!!.id, body) else create(body) }
    }

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(if (editing == null) Res.string.calendar_new_event else if (readOnly) Res.string.calendar_event_details else Res.string.calendar_edit_event)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                OutlinedTextField(titleText, { if (it.length <= 300) titleText = it }, label = { Text(stringResource(Res.string.calendar_title_label)) }, enabled = !readOnly, modifier = Modifier.fillMaxWidth())
                if (editing != null) {
                    ownCalendar?.let { Text(it.name, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                } else if (!readOnly) {
                    Text(stringResource(Res.string.calendar_calendar), style = MaterialTheme.typography.labelLarge)
                    M1Dropdown(
                        selectedLabel = writable.firstOrNull { it.id == calendarId }?.name ?: "",
                        options = writable.map { it.id to it.name },
                        onSelect = { calendarId = it },
                    )
                }
                if (event?.isRecurring == true && readOnly) {
                    Text(stringResource(Res.string.calendar_repeats), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (event?.isRecurring == true && !readOnly) {
                    Text(stringResource(Res.string.calendar_scope_title), style = MaterialTheme.typography.labelLarge)
                    for ((all, label) in listOf(false to Res.string.calendar_scope_this, true to Res.string.calendar_scope_all)) {
                        Row(Modifier.fillMaxWidth().clickable { scopeAll = all }, verticalAlignment = Alignment.CenterVertically) {
                            RadioButton(selected = scopeAll == all, onClick = { scopeAll = all })
                            Text(stringResource(label))
                        }
                    }
                    if (wholeSeries) Text(stringResource(Res.string.calendar_scope_all_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(Res.string.calendar_all_day), modifier = Modifier.weight(1f))
                    Switch(checked = allDay, onCheckedChange = { allDay = it }, enabled = !locked)
                }
                for ((label, isStart) in listOf(Res.string.calendar_start to true, Res.string.calendar_end to false)) {
                    Text(stringResource(label), style = MaterialTheme.typography.labelLarge)
                    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                        OutlinedButton(onClick = { picker = if (isStart) "startDate" else "endDate" }, enabled = !locked, modifier = Modifier.weight(1f)) {
                            Text(dateLabel(if (isStart) startDate else endDate), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers))
                        }
                        if (!allDay) {
                            OutlinedButton(onClick = { picker = if (isStart) "startTime" else "endTime" }, enabled = !locked, modifier = Modifier.weight(1f)) {
                                Text(timeLabel(if (isStart) startTime else endTime), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers))
                            }
                        }
                    }
                }
                if (editing == null) {
                    Text(stringResource(Res.string.calendar_repeat), style = MaterialTheme.typography.labelLarge)
                    M1Dropdown(
                        selectedLabel = stringResource(RECURRENCE.first { it.first == recurrence }.second),
                        options = RECURRENCE.map { it.first to stringResource(it.second) },
                        onSelect = { recurrence = it },
                    )
                }
                Text(stringResource(Res.string.calendar_color), style = MaterialTheme.typography.labelLarge)
                ColorPicker(colorId, enabled = !readOnly) { colorId = it }
                OutlinedTextField(location, { if (it.length <= 500) location = it }, label = { Text(stringResource(Res.string.calendar_location)) }, enabled = !readOnly, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(description, { if (it.length <= 5000) description = it }, label = { Text(stringResource(Res.string.calendar_description)) }, enabled = !readOnly, minLines = 3, modifier = Modifier.fillMaxWidth())
                error?.let { M1ErrorBanner(calendarErrorText(it)) }
                model.error?.let { M1ErrorBanner(calendarErrorText(it)) }
                if (editing != null && !readOnly) {
                    TextButton(onClick = { confirmDelete = true }) { Text(stringResource(Res.string.calendar_delete), color = MaterialTheme.colorScheme.error) }
                }
            }
        },
        confirmButton = {
            if (readOnly) TextButton(onClick = onClose) { Text(stringResource(Res.string.m1_close)) }
            else TextButton(enabled = titleText.isNotBlank() && !model.busy && (editing != null || calendarId != null), onClick = { save() }) { Text(stringResource(Res.string.m1_save)) }
        },
        dismissButton = if (readOnly) null else ({ TextButton(onClick = onClose) { Text(stringResource(Res.string.m1_cancel)) } }),
    )

    when (picker) {
        "startDate" -> M1DatePickerDialog(startDate, onPick = { d ->
            // Keep the length of the event when the start moves.
            val days = startDate.daysUntil(endDate)
            startDate = d
            endDate = CalendarLogic.addDays(d, maxOf(days, 0))
        }, onDismiss = { picker = null })
        "endDate" -> M1DatePickerDialog(endDate, onPick = { endDate = it }, onDismiss = { picker = null })
        "startTime" -> M1TimePickerDialog(startTime, is24, onPick = { t ->
            // Keep the length of the event when the start moves.
            val len = (endTime.hour * 60 + endTime.minute) - (startTime.hour * 60 + startTime.minute)
            startTime = t
            if (endDate == startDate) {
                val e = t.hour * 60 + t.minute + (if (len > 0) len else 60)
                if (e < 24 * 60) endTime = LocalTime(e / 60, e % 60)
            }
        }, onDismiss = { picker = null })
        "endTime" -> M1TimePickerDialog(endTime, is24, onPick = { endTime = it }, onDismiss = { picker = null })
    }
    if (confirmDelete && event != null) {
        M1Confirm(
            stringResource(Res.string.calendar_delete), stringResource(Res.string.calendar_delete_confirm), stringResource(Res.string.calendar_delete),
            onConfirm = { confirmDelete = false; model.act(onDone = { ok -> if (ok) onClose() }) { delete(event.id, scopeAll) } },
            onDismiss = { confirmDelete = false },
        )
    }
}

@Composable
private fun ColorPicker(selected: String?, enabled: Boolean, onSelect: (String?) -> Unit) {
    val palette = nexusPalette()
    val none = stringResource(Res.string.calendar_color_default)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        // null = no colour of its own: the event shows in its calendar's colour.
        ColorDot(null, none, selected == null, enabled, MaterialTheme.colorScheme.surfaceVariant) { onSelect(null) }
        for ((id, _) in CalendarLogic.eventColors) {
            ColorDot(id, stringResource(COLOR_NAMES.getValue(id)), selected == id, enabled, palette.eventColor(id)) { onSelect(id) }
        }
    }
}

@Composable
private fun ColorDot(id: String?, label: String, selected: Boolean, enabled: Boolean, color: androidx.compose.ui.graphics.Color, onClick: () -> Unit) {
    Box(
        Modifier.size(32.dp).clip(CircleShape).background(color)
            .border(if (selected) 3.dp else 1.dp, if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outlineVariant, CircleShape)
            .semantics { contentDescription = label }
            .clickable(enabled = enabled, onClick = onClick),
    )
}
