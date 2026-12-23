@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package io.github.liavnegev.nexus.ui.modules.calendar

import io.github.liavnegev.nexus.ui.kit.FitText
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.material3.Icon
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import io.github.liavnegev.nexus.theme.NexusRadius
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.repo.CalendarData
import io.github.liavnegev.nexus.data.repo.CalendarRepository
import io.github.liavnegev.nexus.data.repo.TasksRepository
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.calendar_err_network
import io.github.liavnegev.nexus.resources.calendar_calendars
import io.github.liavnegev.nexus.resources.calendar_disconnect
import io.github.liavnegev.nexus.resources.calendar_disconnect_confirm
import io.github.liavnegev.nexus.resources.calendar_hide_routines
import io.github.liavnegev.nexus.resources.calendar_importing
import io.github.liavnegev.nexus.resources.calendar_last_sync
import io.github.liavnegev.nexus.resources.calendar_new_event
import io.github.liavnegev.nexus.resources.calendar_next
import io.github.liavnegev.nexus.resources.calendar_not_connected_grantee
import io.github.liavnegev.nexus.resources.calendar_previous
import io.github.liavnegev.nexus.resources.calendar_read_only
import io.github.liavnegev.nexus.resources.calendar_show_tasks
import io.github.liavnegev.nexus.resources.calendar_sync_problem
import io.github.liavnegev.nexus.resources.calendar_today
import io.github.liavnegev.nexus.resources.calendar_view_agenda
import io.github.liavnegev.nexus.resources.calendar_view_month
import io.github.liavnegev.nexus.resources.m1_link_google
import io.github.liavnegev.nexus.resources.module_calendar
import io.github.liavnegev.nexus.resources.retry
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.eventColor
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxDivider
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.NxSegmented
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.modules.m1.M1RoundCheck
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import io.github.liavnegev.nexus.ui.modules.m1.M1Confirm
import io.github.liavnegev.nexus.ui.modules.m1.M1ErrorBanner
import io.github.liavnegev.nexus.ui.modules.m1.SharedBanner
import io.github.liavnegev.nexus.ui.modules.m1.rememberM1Access
import io.github.liavnegev.nexus.ui.parseInstantOrNull
import kotlinx.coroutines.delay
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlinx.datetime.toLocalDateTime
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Clock
import io.github.liavnegev.nexus.ui.rememberFlag
import io.github.liavnegev.nexus.ui.choice
import io.github.liavnegev.nexus.ui.LocalViewState

private const val REFRESH_MS = 10_000L
private const val IMPORT_POLL_MS = 3_000L
private const val VIEW_KEY = "calendar.view"

/** Native Calendar page (ADR-025): agenda and month views, events, calendars, Google connection. */
@Composable
fun CalendarScreen(ctx: ModuleContext) {
    val scope = rememberCoroutineScope()
    val views = LocalViewState.current
    val model = remember(ctx.instanceId) {
        val repo = ctx.repo!!
        // Due dates are drawn into the calendar only for the viewer's own tasks on their own calendar.
        CalendarModel(scope, CalendarRepository(repo, ctx.instanceId), if (ctx.instanceId == null) TasksRepository(repo, null) else null,
            initialView = views.choice(VIEW_KEY, CalView.Agenda, CalView.entries), onView = { views?.put(VIEW_KEY, it.name) })
    }
    val access = rememberM1Access(ctx)
    val prefs = LocalDisplayPrefs.current
    androidx.compose.runtime.SideEffect { model.weekStart = prefs.weekStart }
    var hideRoutines by rememberFlag("calendar.hideRoutines", true)
    var showTasks by rememberFlag("calendar.showTasks", true)
    var target by remember { mutableStateOf<EventTarget?>(null) }

    LaunchedEffect(model) { model.refresh() }
    // Shared calendars change under other people's hands: ask again while the page is open (ADR-022).
    LaunchedEffect(model) {
        while (true) {
            delay(REFRESH_MS)
            model.refresh(withTasks = false)
        }
    }
    LaunchedEffect(model, model.importing) {
        while (model.importing) {
            delay(IMPORT_POLL_MS)
            model.refresh(withTasks = false)
        }
    }
    LaunchedEffect(model, prefs.weekStart) { model.reloadEvents() }

    val data = model.state
    val calendars = data?.calendars ?: emptyList()
    val canWrite = access.canEdit && calendars.any { it.writable }
    ModuleScaffold(
        ctx, onRefresh = { model.refresh() },
        // A pull also asks the server to sync with Google now, not only for what it already has.
        onPull = { if (access.canEdit && model.connected) model.sync() else model.refresh() },
        title = stringResource(Res.string.module_calendar),
        offlineSinceMs = model.offlineSinceMs,
        floatingActionButton = {
            if (canWrite && model.connected) {
                val label = stringResource(Res.string.calendar_new_event)
                FloatingActionButton(containerColor = nexusPalette().accent, contentColor = nexusPalette().accentFg, onClick = {
                    val day = if (model.view == CalView.Month) model.selectedDay else model.today()
                    val now = Clock.System.now().toLocalDateTime(model.zone)
                    target = EventTarget.New(LocalDateTime(day, LocalTime(minOf(23, now.hour + 1), 0)), allDay = false)
                }) { Icon(Lucide.Plus, contentDescription = label) }
            }
        },
    ) {
        SharedBanner(access)
        Box(Modifier.weight(1f)) {
            // The bottom padding lets the last card scroll clear of the floating button.
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = NexusSpace.lg, end = NexusSpace.lg, top = NexusSpace.lg, bottom = 88.dp), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                when {
                    data == null -> item {
                        if (model.loadFailed) M1ErrorBanner(stringResource(Res.string.calendar_err_network), onRetry = { model.refresh() })
                        else LoadingSkeleton(SkeletonKind.Calendar)
                    }
                    !model.connected && !access.isOwner -> item { NxCard { MutedText(stringResource(Res.string.calendar_not_connected_grantee)) } }
                    !model.connected -> item { ConnectPanel(ctx, model, data) }
                    else -> calendarContent(ctx, model, data, access.isOwner, hideRoutines, showTasks, { hideRoutines = it }, { showTasks = it }, { target = it })
                }
            }
        }
    }
    target?.let { t ->
        EventDialog(t, calendars, access.canEdit, model) { target = null }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.calendarContent(
    ctx: ModuleContext,
    model: CalendarModel,
    data: CalendarData,
    isOwner: Boolean,
    hideRoutines: Boolean,
    showTasks: Boolean,
    setHideRoutines: (Boolean) -> Unit,
    setShowTasks: (Boolean) -> Unit,
    open: (EventTarget) -> Unit,
) {
    item { Toolbar(model, hideRoutines, showTasks, setHideRoutines, setShowTasks) }
    model.error?.let { code -> item { M1ErrorBanner(calendarErrorText(code)) } }
    if (isOwner && data.account?.status == "error") {
        item {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(NexusRadius.lg)).background(nexusPalette().warningSoft).padding(NexusSpace.md),
                verticalArrangement = Arrangement.spacedBy(NexusSpace.sm),
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.Top) {
                    Icon(Lucide.TriangleAlert, contentDescription = null, tint = nexusPalette().warning, modifier = Modifier.size(18.dp))
                    Text(stringResource(Res.string.calendar_sync_problem, data.account.lastError ?: ""), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                }
                NxButton(stringResource(Res.string.m1_link_google), io.github.liavnegev.nexus.ui.modules.m1.rememberGoogleLinker(ctx), variant = NxButtonVariant.Outline)
            }
        }
    }
    item {
        val all = model.spans
        when {
            model.importing -> NxCard { MutedText(stringResource(Res.string.calendar_importing)) }
            all == null -> LoadingSkeleton(SkeletonKind.Calendar)
            else -> {
                val (from, to) = CalendarLogic.visibleRange(model.view, model.anchor, model.weekStart)
                val routines = if (hideRoutines) CalendarLogic.findRoutineIds(all, from, to) else emptySet()
                val spans = all.filter { it.event.id !in routines }
                val tasks = if (showTasks) model.dueTasks else emptyList()
                val onOpen = { s: CalSpan -> open(EventTarget.Edit(s)) }
                if (model.view == CalView.Agenda) AgendaView(from, spans, tasks, model.today(), data.calendars, onOpen)
                else MonthView(model.anchor, model.weekStart, model.selectedDay, model.today(), spans, tasks, data.calendars, { model.selectedDay = it }, onOpen)
            }
        }
    }
    item { CalendarsCard(model, data, isOwner) }
}

@Composable
private fun Toolbar(model: CalendarModel, hideRoutines: Boolean, showTasks: Boolean, setHideRoutines: (Boolean) -> Unit, setShowTasks: (Boolean) -> Unit) {
    val prefs = LocalDisplayPrefs.current
    val (from, to) = CalendarLogic.visibleRange(model.view, model.anchor, model.weekStart)
    val title = if (model.view == CalView.Month) monthName(model.anchor) + " " + model.anchor.year
    else DisplayFormat.numericDate(from, prefs.dateFormat) + " – " + DisplayFormat.numericDate(CalendarLogic.addDays(to, -1), prefs.dateFormat)
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            FitText(title, MaterialTheme.typography.titleMedium.merge(NexusNumbers), Modifier.weight(1f))
            // Back/forward chevrons mirror in Hebrew so they keep pointing along the reading direction.
            NxIconButton(Lucide.ChevronLeft, stringResource(Res.string.calendar_previous), onClick = { model.shift(-1) }, mirrorInRtl = true)
            NxButton(stringResource(Res.string.calendar_today), { model.goToday() }, variant = NxButtonVariant.Outline)
            NxIconButton(Lucide.ChevronRight, stringResource(Res.string.calendar_next), onClick = { model.shift(1) }, mirrorInRtl = true)
        }
        NxSegmented(
            options = listOf(CalView.Agenda to stringResource(Res.string.calendar_view_agenda), CalView.Month to stringResource(Res.string.calendar_view_month)),
            selected = model.view,
            onSelect = { model.changeView(it) },
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
            CalendarToggle(hideRoutines, Lucide.EyeOff, stringResource(Res.string.calendar_hide_routines)) { setHideRoutines(!hideRoutines) }
            CalendarToggle(showTasks, Lucide.ListChecks, stringResource(Res.string.calendar_show_tasks)) { setShowTasks(!showTasks) }
        }
    }
}

/** The web's toolbar toggle: an outlined pill with an icon; lit (surface-2) while on. */
@Composable
private fun CalendarToggle(on: Boolean, icon: ImageVector, label: String, onClick: () -> Unit) {
    val p = nexusPalette()
    val shape = RoundedCornerShape(NexusRadius.lg)
    Row(
        Modifier.clip(shape).background(if (on) p.surface2 else p.surface).border(1.dp, p.border, shape)
            .clickable(role = Role.Switch, onClick = onClick).padding(horizontal = NexusSpace.md, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm),
    ) {
        Icon(icon, contentDescription = null, tint = if (on) p.text else p.muted, modifier = Modifier.size(16.dp))
        Text(label, style = MaterialTheme.typography.labelLarge, color = if (on) p.text else p.muted)
    }
}

@Composable
private fun CalendarsCard(model: CalendarModel, data: CalendarData, isOwner: Boolean) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    var confirmDisconnect by remember { mutableStateOf(false) }
    val palette = nexusPalette()
    val prefs = LocalDisplayPrefs.current
    val last = parseInstantOrNull(data.account?.lastSyncAt)?.toLocalDateTime(model.zone)
    NxCard {
        Row(Modifier.fillMaxWidth().clickable { expanded = !expanded }, verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                SectionHeader(stringResource(Res.string.calendar_calendars))
                if (last != null) {
                    Text(
                        stringResource(Res.string.calendar_last_sync, DisplayFormat.numericDate(last.date, prefs.dateFormat) + " " + DisplayFormat.clock(last.hour, last.minute, prefs.timeFormat)),
                        style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted,
                    )
                }
            }
            Icon(if (expanded) Lucide.ChevronUp else Lucide.ChevronDown, contentDescription = null, tint = palette.muted, modifier = Modifier.size(20.dp))
        }
        if (expanded) {
            data.calendars.forEach { c ->
                Row(Modifier.fillMaxWidth().clickable(enabled = isOwner) { model.setSelected(c.id, !c.selected) }.padding(vertical = NexusSpace.xs), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                    M1RoundCheck(c.selected, enabled = isOwner, size = 22.dp)
                    Box(Modifier.size(12.dp).clip(CircleShape).background(palette.eventColor(c.color?.let { CalendarLogic.nearestColorId(it) } ?: CalendarLogic.FALLBACK_COLOR_ID)))
                    Text(c.name, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                    if (!c.writable) Text(stringResource(Res.string.calendar_read_only), style = MaterialTheme.typography.labelMedium, color = palette.muted)
                }
            }
            if (isOwner) NxButton(stringResource(Res.string.calendar_disconnect), { confirmDisconnect = true }, variant = NxButtonVariant.Outline, icon = Lucide.Unplug)
        }
    }
    if (confirmDisconnect) {
        M1Confirm(
            stringResource(Res.string.calendar_disconnect), stringResource(Res.string.calendar_disconnect_confirm), stringResource(Res.string.calendar_disconnect),
            onConfirm = { confirmDisconnect = false; model.disconnect() },
            onDismiss = { confirmDisconnect = false },
        )
    }
}
