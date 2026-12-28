package io.github.liavnegev.nexus.notify

import io.github.liavnegev.nexus.data.NexusJson
import io.github.liavnegev.nexus.platform.KeyValueStore
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/** What the phone does for [NoticeEngine]. */
interface NoticePlatform {
    /** The phone lets the app show notifications now. */
    fun mayShow(): Boolean
    suspend fun show(notice: Notice)
    fun dismiss(tag: String)
    /** Everything this app's reminders and alerts put in the shade. */
    fun dismissAll()
    /** Wakes the app at about [atMs], replacing the wake-up set before; null = none. */
    fun setWake(atMs: Long?)
    /** False while Android limits this app's wake-ups per hour (see [nextWake]). */
    fun mayStep(): Boolean
}

/**
 * Notifications while the app is closed (ADR-029), without Firebase: the background job, the
 * alarm, a push, a restart and the open app all end up here, one at a time.
 */
class NoticeEngine(
    private val store: KeyValueStore,
    private val fetch: suspend () -> NoticeAnswer,
    private val token: () -> String?,
    private val platform: NoticePlatform,
    private val now: () -> Long,
) {
    private val lock = Mutex()

    /** Asks the server and brings the phone in line. False = the server could not be reached. */
    suspend fun sync(): Boolean = lock.withLock { check(timeoutMs = 30_000) }

    /** The alarm rang. Something due is confirmed with the server first, if that takes only a moment. */
    suspend fun onAlarm() = lock.withLock {
        val state = load()
        if (state.scheduled.any { it.atMs <= now() }) check(ALARM_WAIT_MS) else arm(state)
        Unit
    }

    /** After a restart or an app update the phone has forgotten the alarm; what was due meanwhile shows now. */
    suspend fun restore() = onAlarm()

    /** The open app has the list anyway: what was read leaves the shade at once. */
    suspend fun onList(list: List<ServerNotice>) = lock.withLock {
        val state = load()
        val read = readTags(state.posted, list)
        if (read.isEmpty()) return@withLock
        save(state.copy(posted = state.posted - read))
        read.forEach(platform::dismiss)
    }

    /** Signed out: nothing of the account stays behind. */
    suspend fun clear() = lock.withLock { wipe() }

    private suspend fun check(timeoutMs: Long): Boolean {
        val account = token()
        if (account == null) { wipe(); return true }
        val answer = withTimeoutOrNull(timeoutMs) { fetch() } ?: NoticeAnswer.Unreachable
        // Signed out, or in as someone else, while the answer was on its way.
        if (token() != account) { if (token() == null) wipe(); return true }
        val state = load()
        val plan = when {
            answer is NoticeAnswer.Nothing || !platform.mayShow() -> planPaused(state)
            answer is NoticeAnswer.Ok -> planOnline(state, answer.list, answer.upcoming, now())
            else -> planOffline(state, now())
        }
        // Saved first: if the phone stops the app right here, one is missed rather than shown twice.
        save(plan.state)
        plan.dismiss.forEach(platform::dismiss)
        plan.show.forEach { platform.show(it) }
        arm(plan.state)
        return answer !is NoticeAnswer.Unreachable
    }

    private fun arm(state: NoticeState) {
        val next = state.scheduled.minOfOrNull { it.atMs }
        platform.setWake(next?.let { nextWake(now(), it, platform.mayStep()) })
    }

    private fun wipe() {
        store.clear()
        platform.setWake(null)
        platform.dismissAll()
    }

    private fun load(): NoticeState = store.get(KEY)?.let {
        try { NexusJson.decodeFromString(NoticeState.serializer(), it) } catch (_: Exception) { null } // unreadable: start afresh
    } ?: NoticeState()

    private fun save(state: NoticeState) = store.put(KEY, NexusJson.encodeToString(NoticeState.serializer(), state))

    private companion object {
        const val KEY = "state"
        /** Android gives an alarm about ten seconds; finding the server takes up to 2.5 of them. */
        const val ALARM_WAIT_MS = 6_000L
    }
}
