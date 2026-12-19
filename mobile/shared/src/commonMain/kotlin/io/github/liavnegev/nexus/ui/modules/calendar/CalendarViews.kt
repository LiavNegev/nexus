package io.github.liavnegev.nexus.ui.modules.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.api.models.Task
import io.github.liavnegev.nexus.api.models.WeekStart
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.repo.CalCalendar
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.calendar_all_day
import io.github.liavnegev.nexus.resources.calendar_birthday_leading
import io.github.liavnegev.nexus.resources.calendar_birthday_of
import io.github.liavnegev.nexus.resources.calendar_day_heading
import io.github.liavnegev.nexus.resources.calendar_due_chip
import io.github.liavnegev.nexus.resources.calendar_month_0
import io.github.liavnegev.nexus.resources.calendar_month_1
import io.github.liavnegev.nexus.resources.calendar_month_10
import io.github.liavnegev.nexus.resources.calendar_month_11
import io.github.liavnegev.nexus.resources.calendar_month_2
import io.github.liavnegev.nexus.resources.calendar_month_3
import io.github.liavnegev.nexus.resources.calendar_month_4
import io.github.liavnegev.nexus.resources.calendar_month_5
import io.github.liavnegev.nexus.resources.calendar_month_6
import io.github.liavnegev.nexus.resources.calendar_month_7
import io.github.liavnegev.nexus.resources.calendar_month_8
import io.github.liavnegev.nexus.resources.calendar_month_9
import io.github.liavnegev.nexus.resources.calendar_no_events
import io.github.liavnegev.nexus.resources.calendar_no_events_day
import io.github.liavnegev.nexus.resources.calendar_today
import io.github.liavnegev.nexus.resources.calendar_wd_full_0
import io.github.liavnegev.nexus.resources.calendar_wd_full_1
import io.github.liavnegev.nexus.resources.calendar_wd_full_2
import io.github.liavnegev.nexus.resources.calendar_wd_full_3
import io.github.liavnegev.nexus.resources.calendar_wd_full_4
import io.github.liavnegev.nexus.resources.calendar_wd_full_5
import io.github.liavnegev.nexus.resources.calendar_wd_full_6
import io.github.liavnegev.nexus.resources.calendar_wd_short_0
import io.github.liavnegev.nexus.resources.calendar_wd_short_1
import io.github.liavnegev.nexus.resources.calendar_wd_short_2
import io.github.liavnegev.nexus.resources.calendar_wd_short_3
import io.github.liavnegev.nexus.resources.calendar_wd_short_4
import io.github.liavnegev.nexus.resources.calendar_wd_short_5
import io.github.liavnegev.nexus.resources.calendar_wd_short_6
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.eventColor
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.NexusCard
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

private val WEEKDAY_SHORT: List<StringResource> = listOf(
    Res.string.calendar_wd_short_0, Res.string.calendar_wd_short_1, Res.string.calendar_wd_short_2, Res.string.calendar_wd_short_3,
    Res.string.calendar_wd_short_4, Res.string.calendar_wd_short_5, Res.string.calendar_wd_short_6,
)
private val WEEKDAY_FULL: List<StringResource> = listOf(
    Res.string.calendar_wd_full_0, Res.string.calendar_wd_full_1, Res.string.calendar_wd_full_2, Res.string.calendar_wd_full_3,
    Res.string.calendar_wd_full_4, Res.string.calendar_wd_full_5, Res.string.calendar_wd_full_6,
)
private val MONTHS: List<StringResource> = listOf(
    Res.string.calendar_month_0, Res.string.calendar_month_1, Res.string.calendar_month_2, Res.string.calendar_month_3,
    Res.string.calendar_month_4, Res.string.calendar_month_5, Res.string.calendar_month_6, Res.string.calendar_month_7,
    Res.string.calendar_month_8, Res.string.calendar_month_9, Res.string.calendar_month_10, Res.string.calendar_month_11,
)

@Composable
fun monthName(date: LocalDate): String = stringResource(MONTHS[date.month.ordinal])

@Composable
fun dayHeading(day: LocalDate): String =
    stringResource(Res.string.calendar_day_heading, stringResource(WEEKDAY_FULL[CalendarLogic.sundayBased(day)]), day.day.toString(), monthName(day))

/** Event titles as the UI shows them: Google's mixed-language birthday titles rewritten in the UI language. */
@Composable
fun rememberEventTitle(): (String) -> String {
    val marker = "\u0000"
    val of = stringResource(Res.string.calendar_birthday_of, marker)
    val leading = stringResource(Res.string.calendar_birthday_leading, marker)
    return { title -> CalendarLogic.displayTitle(title) { name, hebrewName -> (if (hebrewName) leading else of).replace(marker, name) } }
}

@Composable
fun timeText(t: LocalDateTime): String = DisplayFormat.clock(t.hour, t.minute, LocalDisplayPrefs.current.timeFormat)

@Composable
fun eventColorOf(span: CalSpan, calendars: List<CalCalendar>): Color {
    val colors = calendars.associate { it.id to it.color }
    return nexusPalette().eventColor(CalendarLogic.eventColorId(span.event, colors))
}

/** One event line: colour bar, time (or "All day"), title and place. */
@Composable
fun EventRow(span: CalSpan, calendars: List<CalCalendar>, title: (String) -> String, onClick: () -> Unit) {
    val e = span.event
    Row(
        Modifier.fillMaxWidth().height(IntrinsicSize.Min).clickable(onClick = onClick).padding(vertical = NexusSpace.sm),
        horizontalArrangement = Arrangement.spacedBy(NexusSpace.md),
    ) {
        Box(Modifier.width(4.dp).fillMaxHeight().clip(CircleShape).background(eventColorOf(span, calendars)))
        Text(
            if (e.allDay) stringResource(Res.string.calendar_all_day) else timeText(span.start) + "–" + timeText(span.end),
            style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(96.dp),
        )
        Column(Modifier.weight(1f)) {
            Text(title(e.title).ifEmpty { "—" }, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            e.location?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
    }
}

/** A task's due date as a read-only all-day line, outlined rather than filled like an event. */
@Composable
fun DueTaskRow(task: Task) {
    Row(Modifier.fillMaxWidth().padding(vertical = NexusSpace.sm), horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(4.dp).height(20.dp).clip(CircleShape).border(1.dp, MaterialTheme.colorScheme.outlineVariant, CircleShape))
        Text(stringResource(Res.string.calendar_all_day), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(96.dp))
        Text(
            stringResource(Res.string.calendar_due_chip, task.title.ifEmpty { "—" }),
            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
    }
}

/** The next 30 days as a list; days with nothing on them are skipped. */
@Composable
fun AgendaView(
    from: LocalDate,
    spans: List<CalSpan>,
    tasks: List<Task>,
    today: LocalDate,
    calendars: List<CalCalendar>,
    onOpen: (CalSpan) -> Unit,
) {
    val title = rememberEventTitle()
    val days = (0 until AGENDA_DAYS).map { CalendarLogic.addDays(from, it) }
        .map { day -> Triple(day, CalendarLogic.eventsOn(spans, day), tasks.filter { it.due == day.toString() }) }
        .filter { it.second.isNotEmpty() || it.third.isNotEmpty() }
    if (days.isEmpty()) {
        NexusCard { Text(stringResource(Res.string.calendar_no_events), color = MaterialTheme.colorScheme.onSurfaceVariant) }
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.lg)) {
        for ((day, events, due) in days) {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                Text(
                    (if (day == today) stringResource(Res.string.calendar_today) + " · " else "") + dayHeading(day),
                    style = MaterialTheme.typography.labelLarge,
                    color = if (day == today) nexusPalette().accentInk else MaterialTheme.colorScheme.onSurfaceVariant,
                )
                NexusCard {
                    events.forEachIndexed { i, s ->
                        if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        EventRow(s, calendars, title) { onOpen(s) }
                    }
                    due.forEachIndexed { i, t ->
                        if (i > 0 || events.isNotEmpty()) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        DueTaskRow(t)
                    }
                }
            }
        }
    }
}

/** A month grid (events as colour dots) and, under it, the selected day's events: phone-first. */
@Composable
fun MonthView(
    anchor: LocalDate,
    weekStart: WeekStart,
    selected: LocalDate,
    today: LocalDate,
    spans: List<CalSpan>,
    tasks: List<Task>,
    calendars: List<CalCalendar>,
    onSelect: (LocalDate) -> Unit,
    onOpen: (CalSpan) -> Unit,
) {
    val title = rememberEventTitle()
    val grid = CalendarLogic.monthGrid(anchor, weekStart)
    val first = if (weekStart == WeekStart.MONDAY) 1 else 0
    val palette = nexusPalette()
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Row(Modifier.fillMaxWidth()) {
            for (i in 0 until 7) {
                Text(
                    stringResource(WEEKDAY_SHORT[(first + i) % 7]),
                    style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f), textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
            }
        }
        grid.chunked(7).forEach { week ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                for (day in week) {
                    val inMonth = day.month == anchor.month
                    val events = CalendarLogic.eventsOn(spans, day)
                    val hasTask = tasks.any { it.due == day.toString() }
                    // Friday and Saturday: the Israeli weekend, tinted.
                    val weekend = CalendarLogic.sundayBased(day) >= 5
                    Column(
                        Modifier.weight(1f).height(52.dp).clip(MaterialTheme.shapes.small)
                            .background(if (weekend) MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f) else Color.Transparent)
                            .then(if (day == selected) Modifier.border(1.5.dp, palette.accent, MaterialTheme.shapes.small) else Modifier)
                            .clickable { onSelect(day) }.padding(top = 4.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(
                            day.day.toString(),
                            style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers),
                            color = when {
                                day == today -> palette.accentInk
                                inMonth -> MaterialTheme.colorScheme.onSurface
                                else -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f)
                            },
                        )
                        Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                            events.take(3).forEach { s -> Box(Modifier.size(6.dp).clip(CircleShape).background(eventColorOf(s, calendars))) }
                            if (events.isEmpty() && hasTask) Box(Modifier.size(6.dp).clip(CircleShape).border(1.dp, MaterialTheme.colorScheme.onSurfaceVariant, CircleShape))
                        }
                    }
                }
            }
        }
        Text(
            (if (selected == today) stringResource(Res.string.calendar_today) + " · " else "") + dayHeading(selected),
            style = MaterialTheme.typography.labelLarge,
            modifier = Modifier.padding(top = NexusSpace.md),
        )
        val dayEvents = CalendarLogic.eventsOn(spans, selected)
        val dayTasks = tasks.filter { it.due == selected.toString() }
        NexusCard {
            if (dayEvents.isEmpty() && dayTasks.isEmpty()) {
                Text(stringResource(Res.string.calendar_no_events_day), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            dayEvents.forEachIndexed { i, s ->
                if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                EventRow(s, calendars, title) { onOpen(s) }
            }
            dayTasks.forEachIndexed { i, t ->
                if (i > 0 || dayEvents.isNotEmpty()) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                DueTaskRow(t)
            }
        }
    }
}
