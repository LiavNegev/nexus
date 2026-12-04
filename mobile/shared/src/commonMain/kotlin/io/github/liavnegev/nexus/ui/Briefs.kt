package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.api.models.Brief
import io.github.liavnegev.nexus.api.models.BriefFigure
import io.github.liavnegev.nexus.api.models.BriefItem
import io.github.liavnegev.nexus.api.models.BriefModule
import io.github.liavnegev.nexus.api.models.BriefTile
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.eventColor
import io.github.liavnegev.nexus.theme.nexusPalette
import kotlinx.coroutines.delay
import kotlinx.datetime.LocalDate
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

/*
 * Module briefs (ADR-020): the same cards as the web home page. Each card loads and refreshes on
 * its own timer, so one slow or failing module never holds up the others. Full module pages,
 * and connecting a module ("Set up"), live in the web panel: the card's Open and Set up buttons
 * open it in the browser.
 */

/** Meters turn to the warning colour above this, as on the web (and the server's own warning). */
const val RESOURCE_HIGH_PCT = 85.0

private const val FALLBACK_REFRESH_S = 60

/** One home-screen tile: a live brief, or a plain link for modules that opt out (smart home, apps). */
@Composable
fun BriefTileCard(app: AppController, repo: Repository, tile: BriefTile, refreshTick: Int) {
    val title = tile.title ?: moduleName(tile.module)
    if (tile.kind == BriefTile.Kind.LINK) {
        NexusCard(Modifier.clickable(role = Role.Button) { app.openOnWeb(tile.href) }) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            moduleDescription(tile.module)?.let { Muted(stringResource(it)) }
        }
        return
    }
    val module = BriefModule.entries.firstOrNull { it.value == tile.module } ?: return
    val scope = rememberCoroutineScope()
    val state = remember(repo, tile.module, tile.instanceId) { RemoteState(scope) { repo.brief(module, tile.instanceId) } }
    // Its own timer: ask again after the interval the server named for this module.
    LaunchedEffect(state, refreshTick) {
        while (true) {
            state.refresh()
            delay((state.data?.refreshSeconds ?: FALLBACK_REFRESH_S).coerceAtLeast(15) * 1000L)
        }
    }
    val brief = state.data
    NexusCard {
        BriefHeader(title, tile.sharedBy?.name) { app.openOnWeb(tile.href) }
        when {
            brief == null && state.failed -> {
                Muted(stringResource(Res.string.brief_load_failed))
                TextButton(onClick = { state.refresh() }) { Text(stringResource(Res.string.brief_retry)) }
            }
            brief == null -> Loading()
            brief.status == Brief.Status.NOT_CONFIGURED -> NotConfigured(tile.sharedBy?.name) { app.openOnWeb(brief.href) }
            else -> {
                BriefBody(brief)
                BriefFooter(brief, refreshFailed = state.failed || state.offlineSinceMs != null)
            }
        }
    }
}

@Composable
private fun BriefHeader(title: String, sharedBy: String?, onOpen: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            sharedBy?.let { Text(stringResource(Res.string.brief_shared_by, it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        TextButton(onClick = onOpen) { Text(stringResource(Res.string.brief_open)) }
    }
}

@Composable
private fun Loading() {
    val label = stringResource(Res.string.brief_loading)
    Row(Modifier.semantics { contentDescription = label }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
        Muted(label)
    }
}

/** "Not connected yet": the owner gets a Set up button; someone it is shared with is told who has to do it. */
@Composable
private fun NotConfigured(sharedBy: String?, onSetUp: () -> Unit) {
    Text(stringResource(Res.string.brief_not_connected), style = MaterialTheme.typography.bodyLarge)
    if (sharedBy != null) Muted(stringResource(Res.string.brief_not_connected_shared, sharedBy))
    else Button(onClick = onSetUp) { Text(stringResource(Res.string.brief_set_up)) }
}

@Composable
private fun BriefFooter(brief: Brief, refreshFailed: Boolean) {
    val (tone, label) = when (brief.status) {
        Brief.Status.OK -> LedTone.Ok to Res.string.brief_status_ok
        Brief.Status.WARNING -> LedTone.Warning to Res.string.brief_status_warning
        Brief.Status.ERROR -> LedTone.Danger to Res.string.brief_status_error
        Brief.Status.NOT_CONFIGURED -> LedTone.Off to Res.string.brief_status_not_configured
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Led(tone)
        val reason = brief.reason?.let { reasonText(it) }
        Text(listOfNotNull(stringResource(label), reason).joinToString(" · "), style = MaterialTheme.typography.bodySmall)
    }
    val updated = parseInstantOrNull(brief.updatedAt)?.let { stringResource(Res.string.brief_updated, formatInstant(it)) } ?: stringResource(Res.string.brief_never_updated)
    Text(
        if (refreshFailed) stringResource(Res.string.brief_refresh_failed) + " · " + updated else updated,
        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun reasonText(reason: String): String? = when (reason) {
    "not_connected" -> Res.string.brief_reason_not_connected
    "sync_failed" -> Res.string.brief_reason_sync_failed
    "resource_high" -> Res.string.brief_reason_resource_high
    "container_down" -> Res.string.brief_reason_container_down
    "unavailable" -> Res.string.brief_reason_unavailable
    "print_failed" -> Res.string.brief_reason_print_failed
    "offline" -> Res.string.brief_reason_offline
    else -> null
}?.let { stringResource(it) }

/** The module-specific part of a card. */
@Composable
fun BriefBody(brief: Brief) {
    when (brief.module) {
        BriefModule.CALENDAR -> CalendarBody(brief)
        BriefModule.TASKS -> ItemsBody(brief, Res.string.brief_tasks_empty)
        BriefModule.SERVER -> ServerBody(brief)
        BriefModule.SHOPPING -> ShoppingBody(brief)
        BriefModule.FINANCE -> FinanceBody(brief)
        BriefModule.NUTRITION -> NutritionBody(brief)
        BriefModule.PRINTER -> PrinterBody(brief)
    }
}

// ------------------------------------------------------------------ module bodies

private fun JsonObject?.obj(key: String) = this?.get(key) as? JsonObject
private fun JsonObject?.arr(key: String) = (this?.get(key) as? JsonArray).orEmpty()
private fun JsonObject?.str(key: String) = (this?.get(key) as? JsonPrimitive)?.contentOrNull
private fun JsonObject?.num(key: String) = (this?.get(key) as? JsonPrimitive)?.doubleOrNull
private val Brief.details: JsonObject? get() = detail?.let { JsonObject(it) }
private fun Brief.figure(key: String) = figures.firstOrNull { it.key == key }

@Composable
private fun CalendarBody(brief: Brief) {
    val d = brief.details
    val groups = listOf(Res.string.brief_calendar_today to d.arr("today"), Res.string.brief_calendar_tomorrow to d.arr("tomorrow"))
    if (groups.all { it.second.isEmpty() }) { Muted(stringResource(Res.string.brief_calendar_empty)); return }
    val palette = nexusPalette()
    groups.forEach { (label, events) ->
        if (events.isEmpty()) return@forEach
        Text(stringResource(label), style = MaterialTheme.typography.labelLarge)
        events.forEach { el ->
            val e = el as? JsonObject ?: return@forEach
            val allDay = (e["allDay"] as? JsonPrimitive)?.booleanOrNull == true
            val start = parseInstantOrNull(e.str("startAt"))
            val time = if (allDay) stringResource(Res.string.brief_calendar_all_day) else start?.let { formatTimeOnly(it) }.orEmpty()
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.width(3.dp).fillMaxHeight().clip(CircleShape).background(palette.eventColor(e.str("colorId"))))
                Text(time, style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers), color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(e.str("title").orEmpty(), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            }
        }
    }
}

/** Up to three titles plus "+N more" (tasks, shopping). */
@Composable
private fun ItemsBody(brief: Brief, empty: StringResource?) {
    if (brief.items.isEmpty()) { empty?.let { Muted(stringResource(it)) }; return }
    val palette = nexusPalette()
    brief.items.forEach { item ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            Text(item.text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            item.meta?.let { m ->
                Text(
                    metaText(m), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers),
                    color = when (item.tone) {
                        BriefItem.Tone.DANGER -> palette.danger
                        BriefItem.Tone.WARNING -> palette.warning
                        else -> MaterialTheme.colorScheme.onSurfaceVariant
                    },
                )
            }
        }
    }
    if (brief.more > 0) Muted(stringResource(Res.string.brief_more, brief.more.toString()))
}

/** An item's meta is a machine value: a date-time or a date, shown in the person's formats. */
@Composable
private fun metaText(meta: String): String {
    parseInstantOrNull(meta)?.let { return formatInstant(it) }
    val date = try { LocalDate.parse(meta.take(10)) } catch (_: Exception) { null }
    return date?.let { DisplayFormat.numericDate(it, LocalDisplayPrefs.current.dateFormat) } ?: meta
}

@Composable
private fun ServerBody(brief: Brief) {
    listOf("cpu", "ram", "disk").forEach { key ->
        val f = brief.figure(key) ?: return@forEach
        val pct = f.value
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(figureLabel(brief.module, key), style = MaterialTheme.typography.bodyMedium)
            Text(figureText(f), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers))
        }
        Meter(pct?.div(100), warn = pct != null && pct > RESOURCE_HIGH_PCT)
    }
    val uptime = brief.figure("uptime")
    val containers = brief.details.obj("containers")
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        uptime?.let { Text(figureLabel(brief.module, "uptime") + " " + figureText(it), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers)) }
        Text(
            if (containers == null) stringResource(Res.string.brief_server_docker_down)
            else stringResource(Res.string.brief_server_containers, (containers.num("running") ?: 0.0).toInt().toString(), (containers.num("stopped") ?: 0.0).toInt().toString()),
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ShoppingBody(brief: Brief) {
    brief.figure("toBuy")?.let { BigFigure(brief.module, it) }
    ItemsBody(brief, Res.string.brief_shopping_empty)
}

/** Balance and spending stay hidden until tapped (each time the card is shown), as on the web. */
@Composable
private fun FinanceBody(brief: Brief) {
    var shown by remember { mutableStateOf(false) }
    val hidden = brief.`private` && !shown
    val toggle = stringResource(if (shown) Res.string.brief_private_hide else Res.string.brief_private_show)
    val hiddenLabel = stringResource(Res.string.brief_private_hidden)
    Column(
        Modifier.fillMaxWidth()
            .clickable(enabled = brief.`private`, role = Role.Button, onClickLabel = toggle) { shown = !shown }
            .semantics { if (brief.`private`) stateDescription = if (hidden) hiddenLabel else "" },
        verticalArrangement = Arrangement.spacedBy(NexusSpace.xs),
    ) {
        brief.figures.forEach { f ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(figureLabel(brief.module, f.key), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(if (hidden) "••••••" else figureText(f), style = MaterialTheme.typography.titleMedium.merge(NexusNumbers))
            }
        }
        if (brief.`private`) Muted(toggle)
    }
}

@Composable
private fun NutritionBody(brief: Brief) {
    val calories = brief.figure("calories")
    if (calories != null) {
        Text(figureText(calories), style = MaterialTheme.typography.titleLarge.merge(NexusNumbers))
        val goal = calories.max
        if (goal != null && goal > 0) {
            Meter(calories.value?.div(goal), warn = false)
            Muted(stringResource(Res.string.brief_nutrition_of_goal, DisplayFormat.grouped(goal)))
        } else {
            Muted(stringResource(Res.string.brief_nutrition_no_goal))
        }
    }
    val logged = brief.details.arr("meals").mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.toSet()
    val meals = listOf("breakfast" to Res.string.brief_meal_breakfast, "lunch" to Res.string.brief_meal_lunch, "dinner" to Res.string.brief_meal_dinner, "snack" to Res.string.brief_meal_snack)
    val yes = stringResource(Res.string.brief_meal_logged)
    val no = stringResource(Res.string.brief_meal_not_logged)
    Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        meals.forEach { (key, label) ->
            val done = key in logged
            // The mark is visual; the state is also said in words for screen readers.
            Text(
                (if (done) "✓ " else "") + stringResource(label),
                style = MaterialTheme.typography.bodySmall,
                color = if (done) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.semantics { stateDescription = if (done) yes else no },
            )
        }
    }
}

@Composable
private fun PrinterBody(brief: Brief) {
    val d = brief.details
    val state = d.str("state") ?: "unknown"
    val active = state == "printing" || state == "paused" || state == "preparing"
    if (!active) {
        Text(if (state == "idle") stringResource(Res.string.brief_printer_idle) else printerState(state), style = MaterialTheme.typography.bodyLarge)
        return
    }
    Text(listOfNotNull(printerState(state), d.str("jobName")).joinToString(" · "), style = MaterialTheme.typography.bodyLarge)
    val pct = d.num("progressPct")
    Meter(pct?.div(100), warn = false)
    val remaining = (d?.get("remainingS") as? JsonPrimitive)?.longOrNull
    Text(
        listOfNotNull(pct?.let { "${it.toInt()}%" }, remaining?.let { durationText(it) + " " + stringResource(Res.string.brief_printer_remaining) }).joinToString(" · "),
        style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun printerState(state: String): String = stringResource(
    when (state) {
        "preparing" -> Res.string.printer_state_preparing
        "printing" -> Res.string.printer_state_printing
        "paused" -> Res.string.printer_state_paused
        "finished" -> Res.string.printer_state_finished
        "failed" -> Res.string.printer_state_failed
        "offline" -> Res.string.printer_state_offline
        "idle" -> Res.string.printer_state_idle
        else -> Res.string.printer_state_unknown
    },
)

// ------------------------------------------------------------------ figures

@Composable
private fun BigFigure(module: BriefModule, f: BriefFigure) {
    Column {
        Muted(figureLabel(module, f.key))
        Text(figureText(f), style = MaterialTheme.typography.headlineSmall.merge(NexusNumbers))
    }
}

/** A gray meter (orange is kept for selection and attention); the warning colour when high. */
@Composable
private fun Meter(fraction: Double?, warn: Boolean) {
    val palette = nexusPalette()
    LinearProgressIndicator(
        progress = { (fraction ?: 0.0).toFloat().coerceIn(0f, 1f) },
        modifier = Modifier.fillMaxWidth(),
        color = if (warn) palette.warning else palette.muted,
        trackColor = palette.border,
    )
}

@Composable
private fun figureText(f: BriefFigure): String {
    val v = f.value ?: return stringResource(Res.string.brief_no_value)
    return when (f.unit) {
        BriefFigure.Unit.PERCENT -> "${v.toInt()}%"
        BriefFigure.Unit.MONEY -> DisplayFormat.money(v, f.currency, LocalUiLanguage.current)
        BriefFigure.Unit.KCAL -> DisplayFormat.grouped(v) + " " + stringResource(Res.string.brief_unit_kcal)
        BriefFigure.Unit.DURATION_S -> durationText(v.toLong())
        BriefFigure.Unit.COUNT -> DisplayFormat.grouped(v)
    }
}

@Composable
private fun durationText(seconds: Long): String = DisplayFormat.durationParts(seconds).map { (n, unit) ->
    stringResource(
        when (unit) {
            DisplayFormat.DurationUnit.Days -> Res.string.brief_dur_days
            DisplayFormat.DurationUnit.Hours -> Res.string.brief_dur_hours
            DisplayFormat.DurationUnit.Minutes -> Res.string.brief_dur_minutes
        },
        n.toString(),
    )
}.joinToString(" ")

@Composable
private fun figureLabel(module: BriefModule, key: String): String = when ("${module.value}.$key") {
    "calendar.today" -> Res.string.brief_fig_calendar_today
    "tasks.dueToday" -> Res.string.brief_fig_tasks_due_today
    "tasks.overdue" -> Res.string.brief_fig_tasks_overdue
    "server.cpu" -> Res.string.brief_fig_server_cpu
    "server.ram" -> Res.string.brief_fig_server_ram
    "server.disk" -> Res.string.brief_fig_server_disk
    "server.uptime" -> Res.string.brief_fig_server_uptime
    "shopping.toBuy" -> Res.string.brief_fig_shopping_to_buy
    "finance.balance" -> Res.string.brief_fig_finance_balance
    "finance.monthSpending" -> Res.string.brief_fig_finance_month_spending
    "nutrition.calories" -> Res.string.brief_fig_nutrition_calories
    "printer.progress" -> Res.string.brief_fig_printer_progress
    "printer.remaining" -> Res.string.brief_fig_printer_remaining
    else -> null
}?.let { stringResource(it) } ?: humanize(key)

private fun moduleDescription(id: String): StringResource? = when (id) {
    "smartHome" -> Res.string.brief_link_smart_home
    "apps" -> Res.string.brief_link_apps
    else -> null
}

@Composable
private fun Muted(text: String) = Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

fun humanize(key: String): String {
    val sb = StringBuilder()
    key.forEachIndexed { i, c ->
        if (c == '_' || c == '-') sb.append(' ')
        else if (c.isUpperCase() && i > 0) sb.append(' ').append(c.lowercaseChar())
        else sb.append(if (i == 0) c.uppercaseChar() else c)
    }
    return sb.toString()
}
