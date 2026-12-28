package io.github.liavnegev.nexus.notify

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlin.time.Instant

/*
 * What to show in the phone's notification shade, what to keep for later and when to wake up
 * (ADR-029). Pure: the server's answer, the saved state and the clock go in, a plan comes out.
 *
 * A reminder can reach the phone twice: the alarm rings here, and the server writes the same
 * reminder into its list. Both carry the same key, so whichever comes first is shown and the
 * other is dropped. Every other notification is told apart by its id: its key names the thing it
 * is about, and the same container may well fail twice.
 */

/** One entry of GET /notifications. */
@Serializable
data class ServerNotice(
    val id: String,
    val kind: String,
    val params: Map<String, JsonElement> = emptyMap(),
    val link: String? = null,
    val readAt: String? = null,
    val createdAt: String,
    val key: String? = null,
) {
    val createdMs: Long get() = parseMs(createdAt) ?: 0L
    val tag: String get() = if (key != null && isReminder(kind)) key else id
}

/** One entry of GET /notifications/upcoming. */
@Serializable
data class UpcomingItem(
    val key: String,
    val at: String,
    val kind: String,
    val params: Map<String, JsonElement> = emptyMap(),
    val link: String? = null,
) {
    val atMs: Long get() = parseMs(at) ?: 0L
}

/** GET /notifications/upcoming. [pushEnabled] is the master switch. */
@Serializable
data class Upcoming(val pushEnabled: Boolean = true, val now: String? = null, val items: List<UpcomingItem> = emptyList())

/** Something to show. [tag] identifies it in the shade. */
data class Notice(val tag: String, val kind: String, val params: Map<String, JsonElement>, val link: String?, val atMs: Long)

/** What the phone remembers between runs, also over a restart. */
@Serializable
data class NoticeState(
    /** Nothing written before this moment (the server's clock) is shown. Null = not started: the next check sets it. */
    val sinceMs: Long? = null,
    /** Tag -> when it was dealt with (shown, read, or too late to show). */
    val handled: Map<String, Long> = emptyMap(),
    /** Tags put in the shade by us and not known to be gone. */
    val posted: Set<String> = emptySet(),
    val scheduled: List<UpcomingItem> = emptyList(),
)

data class NoticePlan(val state: NoticeState, val show: List<Notice> = emptyList(), val dismiss: Set<String> = emptySet())

private const val MINUTE = 60_000L
private const val HOUR = 60 * MINUTE
private const val DAY = 24 * HOUR

/** An unread notification older than this is news no more; the bell in the app still has it. */
private const val MAX_AGE = 3 * DAY
/** Longer than [MAX_AGE], so whatever is forgotten is already too old to be shown again. */
private const val KEEP_HANDLED = 7 * DAY

internal fun parseMs(iso: String?): Long? = try { iso?.let { Instant.parse(it).toEpochMilliseconds() } } catch (_: Exception) { null }

fun isReminder(kind: String): Boolean = kind == "nutrition.mealReminder" || kind == "calendar.eventSoon" || kind == "tasks.due"

/**
 * A reminder can come late (the phone was off or saving battery). Past a point it is only
 * confusing: an event that has started, lunch in the evening.
 */
internal fun stillUseful(kind: String, params: Map<String, JsonElement>, atMs: Long, nowMs: Long): Boolean = when (kind) {
    "calendar.eventSoon" -> nowMs <= maxOf(parseMs((params["at"] as? JsonPrimitive)?.contentOrNull) ?: atMs, atMs) + 15 * MINUTE
    "nutrition.mealReminder" -> nowMs <= atMs + 2 * HOUR
    "tasks.due" -> nowMs <= atMs + 12 * HOUR
    else -> true
}

/** Nothing may be shown (the master switch or the phone's permission is off): forget the reminders and start afresh later. */
fun planPaused(state: NoticeState): NoticePlan = NoticePlan(NoticeState(posted = state.posted))

/** The server answered: it decides. A reminder it no longer lists (the meal was logged, the event moved) is dropped. */
fun planOnline(state: NoticeState, list: List<ServerNotice>, upcoming: Upcoming, nowMs: Long): NoticePlan {
    if (!upcoming.pushEnabled) return planPaused(state)
    val serverNow = parseMs(upcoming.now) ?: nowMs
    val since = state.sinceMs ?: serverNow
    val oldest = maxOf(since, serverNow - MAX_AGE)
    val handled = state.handled.toMutableMap()
    val show = mutableListOf<Notice>()
    fun offer(n: Notice, wanted: Boolean) {
        if (n.tag in handled) return
        handled[n.tag] = nowMs
        if (wanted) show += n
    }

    // The server keeps a reminder among the upcoming ones for ten minutes after its time, unless the
    // meal was logged meanwhile; its own list still has the reminder it wrote at that moment.
    val due = upcoming.items.mapTo(mutableSetOf()) { it.key }
    fun logged(n: ServerNotice) = n.kind == "nutrition.mealReminder" && n.createdMs > serverNow - 9 * MINUTE && n.tag !in due

    for (n in list.sortedBy { it.createdMs }) {
        val fresh = n.readAt == null && n.createdMs > oldest && stillUseful(n.kind, n.params, n.createdMs, serverNow) && !logged(n)
        offer(Notice(n.tag, n.kind, n.params, n.link, n.createdMs), fresh)
    }
    for (i in upcoming.items.filter { it.atMs <= nowMs }.sortedBy { it.atMs }) {
        offer(Notice(i.key, i.kind, i.params, i.link, i.atMs), stillUseful(i.kind, i.params, i.atMs, nowMs))
    }

    val read = readTags(state.posted, list)
    val listed = list.mapTo(mutableSetOf()) { it.tag }
    val kept = handled.filter { (tag, at) -> tag in listed || at > nowMs - KEEP_HANDLED }
    return NoticePlan(
        NoticeState(
            sinceMs = since,
            handled = kept,
            posted = (state.posted - read).filterTo(mutableSetOf()) { it in kept } + show.map { it.tag },
            scheduled = upcoming.items.filter { it.atMs > nowMs && it.key !in kept }.sortedBy { it.atMs },
        ),
        show, read,
    )
}

/** The server cannot be asked: a reminder too many is better than one that never came. */
fun planOffline(state: NoticeState, nowMs: Long): NoticePlan {
    val (due, later) = state.scheduled.partition { it.atMs <= nowMs }
    val show = due.filter { it.key !in state.handled && stillUseful(it.kind, it.params, it.atMs, nowMs) }
        .map { Notice(it.key, it.kind, it.params, it.link, it.atMs) }
    return NoticePlan(
        state.copy(handled = state.handled + due.associate { it.key to nowMs }, posted = state.posted + show.map { it.tag }, scheduled = later),
        show,
    )
}

/** What of [posted] was read, here or on another device. */
fun readTags(posted: Set<String>, list: List<ServerNotice>): Set<String> =
    list.filter { it.readAt != null && it.tag in posted }.mapTo(mutableSetOf()) { it.tag }

/**
 * When to wake up next for [atMs]. Without the "exact alarms" permission Android may deliver an
 * alarm late, by up to three quarters of the time it was set ahead (an hour at most). So the way
 * there is made in steps: each one is set so that even its latest delivery is before [atMs], and
 * the last one is set so shortly before that it can only be a minute or so late.
 * Android limits the wake-ups per hour of an app that is seldom used; [mayStep] is false then,
 * because the steps would use up the one that matters.
 */
fun nextWake(nowMs: Long, atMs: Long, mayStep: Boolean): Long {
    val left = atMs - nowMs
    if (!mayStep || left <= 2 * MINUTE) return maxOf(atMs, nowMs)
    return nowMs + maxOf(left - HOUR, left * 4 / 7)
}
