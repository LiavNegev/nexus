package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.api.models.CalendarEvent
import io.github.liavnegev.nexus.api.models.Entity
import io.github.liavnegev.nexus.api.models.PrinterStatus
import io.github.liavnegev.nexus.api.models.ShoppingItem
import io.github.liavnegev.nexus.api.models.Task
import io.github.liavnegev.nexus.layout.BlockKind
import io.github.liavnegev.nexus.layout.WidgetContent
import io.github.liavnegev.nexus.layout.Widgets
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.eventColor
import io.github.liavnegev.nexus.theme.nexusPalette
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

/** Callbacks for the few widgets that can change data. The screen binds each to its block's instance. */
class WidgetActions(
    val setShoppingState: (itemId: String, state: String) -> Unit,
    val setTaskCompleted: (task: Task, completed: Boolean) -> Unit,
    val runEntityAction: (entityId: String, action: String) -> Unit,
)

private fun defaultTitle(kind: BlockKind): StringResource? = when (kind) {
    BlockKind.ShoppingList -> Res.string.widget_shopping
    BlockKind.CalendarAgenda -> Res.string.widget_calendar
    BlockKind.TasksList -> Res.string.widget_tasks
    BlockKind.SmartHomeRoom -> Res.string.widget_room
    BlockKind.SmartHomeEntity -> Res.string.widget_entity
    BlockKind.PrinterStatus -> Res.string.widget_printer
    BlockKind.NutritionToday -> Res.string.widget_nutrition
    BlockKind.FinanceSummary -> Res.string.widget_finance
    BlockKind.ServerStats -> Res.string.widget_server
    else -> null
}

@Composable
fun WidgetView(kind: BlockKind, customTitle: String?, content: WidgetContent, actions: WidgetActions) {
    val title = customTitle ?: defaultTitle(kind)?.let { stringResource(it) }
    when (content) {
        is WidgetContent.Heading -> if (content.text.isNotBlank()) {
            Text(content.text, style = MaterialTheme.typography.titleLarge, modifier = Modifier.fillMaxWidth().padding(top = NexusSpace.sm))
        }
        is WidgetContent.Shopping -> NexusCard(title = title) { ShoppingView(content, actions) }
        is WidgetContent.Agenda -> NexusCard(title = title) { AgendaView(content.events) }
        is WidgetContent.Tasks -> NexusCard(title = title) { TasksView(content, actions) }
        is WidgetContent.RoomW -> NexusCard(title = customTitle ?: content.room.name) {
            if (content.room.entities.isEmpty()) Muted(stringResource(Res.string.room_empty))
            content.room.entities.forEach { EntityRow(it, actions) }
        }
        is WidgetContent.EntityW -> NexusCard(title = customTitle) { EntityRow(content.entity, actions) }
        is WidgetContent.Printer -> NexusCard(title = title) { PrinterView(content.status) }
        is WidgetContent.BriefW -> NexusCard(title = customTitle ?: moduleName(content.brief.module.value)) {
            if (content.brief.status == io.github.liavnegev.nexus.api.models.Brief.Status.NOT_CONFIGURED) Muted(stringResource(Res.string.brief_not_connected))
            else BriefBody(content.brief)
        }
        is WidgetContent.Generic -> NexusCard(title = title) { GenericView(content.data) }
        WidgetContent.Unsupported -> PlaceholderCard(title, stringResource(Res.string.widget_unsupported))
        WidgetContent.Unavailable -> PlaceholderCard(title, stringResource(Res.string.widget_unavailable))
        WidgetContent.NotFound -> PlaceholderCard(title, stringResource(Res.string.widget_not_found))
    }
}

@Composable
private fun PlaceholderCard(title: String?, message: String) {
    NexusCard(title = title) { Muted(message) }
}

@Composable
private fun Muted(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun ShoppingView(c: WidgetContent.Shopping, actions: WidgetActions) {
    if (c.items.isEmpty()) { Muted(stringResource(Res.string.shopping_empty)); return }
    val other = stringResource(Res.string.shopping_uncategorized)
    val groups = c.items.groupBy { it.categoryId?.let { id -> c.categories[id] } ?: other }
    groups.forEach { (cat, items) ->
        Text(cat, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        items.forEach { item ->
            val checked = item.state == ShoppingItem.State.IN_CART
            Row(
                Modifier.fillMaxWidth().then(if (c.canEdit) Modifier.clickable { actions.setShoppingState(item.id, if (checked) "needed" else "in_cart") } else Modifier),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Checkbox(checked = checked, onCheckedChange = null, enabled = c.canEdit)
                Text(
                    listOfNotNull(item.emoji, item.name, item.quantity?.let { "($it)" }).joinToString(" "),
                    style = MaterialTheme.typography.bodyLarge,
                    textDecoration = if (checked) TextDecoration.LineThrough else null,
                    modifier = Modifier.padding(start = NexusSpace.sm),
                )
            }
        }
    }
}

@Composable
private fun AgendaView(events: List<CalendarEvent>) {
    if (events.isEmpty()) { Muted(stringResource(Res.string.calendar_empty)); return }
    val palette = nexusPalette()
    events.forEach { e ->
        val start = parseInstantOrNull(e.startAt)
        val whenText = if (e.allDay) stringResource(Res.string.calendar_all_day) else start?.let { formatInstant(it) }.orEmpty()
        // As on the web: a bar in the event's Nexus colour on the start edge.
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            Box(Modifier.width(3.dp).fillMaxHeight().clip(CircleShape).background(palette.eventColor(e.colorId)))
            Column(Modifier.weight(1f)) {
                Text(e.title, style = MaterialTheme.typography.bodyLarge)
                Text(
                    listOfNotNull(whenText.takeIf { it.isNotBlank() }, e.location?.takeIf { it.isNotBlank() }).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun TasksView(c: WidgetContent.Tasks, actions: WidgetActions) {
    if (c.tasks.isEmpty()) { Muted(stringResource(Res.string.tasks_empty)); return }
    c.tasks.forEach { t ->
        val done = t.status == Task.Status.COMPLETED
        Row(
            Modifier.fillMaxWidth().then(if (c.canEdit) Modifier.clickable { actions.setTaskCompleted(t, !done) } else Modifier),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(checked = done, onCheckedChange = null, enabled = c.canEdit)
            Column(Modifier.padding(start = NexusSpace.sm)) {
                Text(t.title, style = MaterialTheme.typography.bodyLarge, textDecoration = if (done) TextDecoration.LineThrough else null)
                t.due?.let { Text(stringResource(Res.string.tasks_due, it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
        }
    }
}

@Composable
private fun EntityRow(e: Entity, actions: WidgetActions) {
    val action = Widgets.entityToggleAction(e)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Column(Modifier.weight(1f)) {
            Text(e.name, style = MaterialTheme.typography.bodyLarge)
            val unit = (e.attributes["unit_of_measurement"] as? JsonPrimitive)?.content
            Text(
                when (e.state) { "on" -> stringResource(Res.string.entity_state_on); "off" -> stringResource(Res.string.entity_state_off); else -> e.state } + (unit?.let { " $it" } ?: ""),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (action != null) {
            Switch(checked = e.state == "on", onCheckedChange = { actions.runEntityAction(e.entityId, action) })
        }
    }
}

@Composable
private fun PrinterView(s: PrinterStatus) {
    if (!s.configured) { Muted(stringResource(Res.string.printer_not_configured)); return }
    val stateText = stringResource(
        when (s.state) {
            PrinterStatus.State.IDLE -> Res.string.printer_state_idle
            PrinterStatus.State.PREPARING -> Res.string.printer_state_preparing
            PrinterStatus.State.PRINTING -> Res.string.printer_state_printing
            PrinterStatus.State.PAUSED -> Res.string.printer_state_paused
            PrinterStatus.State.FINISHED -> Res.string.printer_state_finished
            PrinterStatus.State.FAILED -> Res.string.printer_state_failed
            PrinterStatus.State.OFFLINE -> Res.string.printer_state_offline
            PrinterStatus.State.UNKNOWN -> Res.string.printer_state_unknown
        },
    )
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Led(
            when (s.state) {
                PrinterStatus.State.PRINTING -> LedTone.Live
                PrinterStatus.State.FINISHED -> LedTone.Ok
                PrinterStatus.State.PREPARING, PrinterStatus.State.PAUSED -> LedTone.Warning
                PrinterStatus.State.FAILED -> LedTone.Danger
                else -> LedTone.Off
            },
        )
        Text(listOfNotNull(stateText, s.jobName).joinToString(" · "), style = MaterialTheme.typography.bodyLarge)
    }
    s.progress?.let { p ->
        // Meters are gray; orange is kept for selection and attention (redesign brief §2).
        LinearProgressIndicator(
            progress = { (p / 100.0).toFloat().coerceIn(0f, 1f) },
            modifier = Modifier.fillMaxWidth(),
            color = nexusPalette().muted,
            trackColor = nexusPalette().border,
        )
        Muted(stringResource(Res.string.printer_progress, p.toInt().toString()) + (s.remainingMinutes?.let { " · " + stringResource(Res.string.printer_remaining, it.toString()) } ?: ""))
    }
    s.layer?.let { l ->
        if (l.current != null && l.total != null) Muted(stringResource(Res.string.printer_layer, l.current.toString(), l.total.toString()))
    }
    s.temperatures.nozzle?.current?.let { LabelValueRow(stringResource(Res.string.printer_nozzle), "${it.toInt()}°C" + (s.temperatures.nozzle.target?.let { t -> " / ${t.toInt()}°C" } ?: "")) }
    s.temperatures.bed?.current?.let { LabelValueRow(stringResource(Res.string.printer_bed), "${it.toInt()}°C" + (s.temperatures.bed.target?.let { t -> " / ${t.toInt()}°C" } ?: "")) }
    if (s.ams.isNotEmpty()) {
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            s.ams.forEach { a ->
                val color = parseHexColor(a.color) ?: MaterialTheme.colorScheme.surfaceVariant
                Box(Modifier.size(if (a.active) 28.dp else 20.dp).clip(CircleShape).background(color))
            }
        }
    }
}

private fun parseHexColor(hex: String?): Color? {
    val h = hex?.removePrefix("#") ?: return null
    if (h.length != 6) return null
    val v = h.toLongOrNull(16) ?: return null
    return Color(0xFF000000L or v)
}

/** nutrition.today / finance.summary / server.stats: payload shape is not fixed by the contract, so show scalar fields. */
@Composable
private fun GenericView(data: JsonObject) {
    val rows = mutableListOf<Pair<String, String>>()
    fun walk(prefix: String, o: JsonObject, depth: Int) {
        for ((k, v) in o) {
            val label = (if (prefix.isEmpty()) "" else "$prefix · ") + humanize(k)
            when (v) {
                is JsonPrimitive -> if (v.content != "null") rows += label to v.content
                is JsonObject -> if (depth < 1) walk(label, v, depth + 1)
                is JsonArray -> {}
            }
        }
    }
    walk("", data, 0)
    if (rows.isEmpty()) Muted(stringResource(Res.string.no_data))
    rows.take(14).forEach { (l, v) -> LabelValueRow(l, v) }
}

fun humanize(key: String): String {
    val sb = StringBuilder()
    key.forEachIndexed { i, c ->
        if (c == '_' || c == '-') sb.append(' ')
        else if (c.isUpperCase() && i > 0) sb.append(' ').append(c.lowercaseChar())
        else sb.append(if (i == 0) c.uppercaseChar() else c)
    }
    return sb.toString()
}
