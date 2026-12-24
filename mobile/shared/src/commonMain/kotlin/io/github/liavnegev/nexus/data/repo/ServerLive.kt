package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.NexusJson
import io.github.liavnegev.nexus.data.Repository
import io.ktor.client.plugins.HttpTimeoutConfig
import io.ktor.client.plugins.timeout
import io.ktor.client.request.accept
import io.ktor.client.request.parameter
import io.ktor.client.request.prepareGet
import io.ktor.client.statement.bodyAsChannel
import io.ktor.http.ContentType
import io.ktor.utils.io.readUTF8Line
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlin.math.abs

/** How much of the past the live chart shows; the server keeps the same 5 minutes. */
const val LIVE_WINDOW_MS = 5 * 60_000L

/** A hole longer than this (the server samples every 2 s) breaks the live line. */
const val LIVE_GAP_MS = 10_000L

enum class LiveStatus { Connecting, Live, Reconnecting, Unavailable }

/** The points of one event of GET /server/live; null for an event the app does not know. */
fun parseLiveEvent(event: SseEvent): List<HistoryPoint>? = try {
    when (event.event) {
        "history" -> NexusJson.decodeFromString(HistoryAnswer.serializer(), event.data).points
        "sample" -> listOf(NexusJson.decodeFromString(HistoryPoint.serializer(), event.data))
        else -> null
    }
} catch (_: Exception) { null }

/** Adds [incoming] by time (a reconnect sends points the chart already has) and drops what left the window. */
fun mergeLive(existing: List<HistoryPoint>, incoming: List<HistoryPoint>, keepMs: Long = LIVE_WINDOW_MS + 2 * LIVE_GAP_MS): List<HistoryPoint> {
    if (incoming.isEmpty()) return existing
    val all = (existing + incoming).associateBy { it.t }.values.sortedBy { it.t }
    val oldest = all.last().t - keepMs
    return all.dropWhile { it.t < oldest }
}

/**
 * The time at the live chart's right edge, on the server's clock (the phone's may be off). It runs
 * [delayMs] behind the newest sample, so the next one has arrived before its place comes into view
 * and the line glides in instead of jumping every two seconds.
 */
class LiveClock(private val delayMs: Long = 3_000L) {
    private var newest: Long? = null
    private var target: Double? = null
    private var offset: Double? = null

    /** After a reconnect the server's clock is learned again. */
    fun reset() { newest = null; target = null }

    fun onSample(t: Long) { newest = maxOf(newest ?: t, t) }

    /** [frameMs] is the time of this frame, from any steady clock. 0 until the first sample. */
    fun frame(frameMs: Long): Long {
        newest?.let {
            val seen = (it - frameMs).toDouble()
            // The sample that travelled fastest tells the time best.
            target = maxOf(target ?: seen, seen)
            newest = null
        }
        val t = target ?: return offset?.let { edge(frameMs, it) } ?: 0L
        val o = offset
        // Corrections are spread over many frames; a large one (the phone slept) is applied at once.
        offset = if (o == null || abs(t - o) > SNAP_MS) t else o + (t - o) * EASE
        return edge(frameMs, offset!!)
    }

    private fun edge(frameMs: Long, offset: Double) = (frameMs + offset).toLong() - delayMs

    private companion object {
        const val SNAP_MS = 5_000.0
        const val EASE = 0.05
    }
}

/**
 * Reads GET /server/live until cancelled, reconnecting with backoff. The server samples only while
 * someone listens, so the caller runs this only while the chart is on screen. Ends by itself when
 * the server refuses it (4xx: not an admin, or a server without this endpoint).
 */
internal suspend fun Repository.streamServerLive(container: String?, onStatus: (LiveStatus) -> Unit, onPoints: (List<HistoryPoint>) -> Unit) {
    var backoff = SmartHomeRepository.INITIAL_BACKOFF_MS
    onStatus(LiveStatus.Connecting)
    while (currentCoroutineContext().isActive) {
        try {
            client.prepareGet("$base/server/live") {
                accept(ContentType.Text.EventStream)
                container?.let { parameter("container", it) }
                timeout {
                    requestTimeoutMillis = HttpTimeoutConfig.INFINITE_TIMEOUT_MS
                    socketTimeoutMillis = 40_000 // a comment line arrives every 15 s at the latest
                }
            }.execute { response ->
                if (response.status.value !in 200..299) throw ApiException(response.status.value)
                onStatus(LiveStatus.Live)
                backoff = SmartHomeRepository.INITIAL_BACKOFF_MS
                val channel = response.bodyAsChannel()
                val parser = SseParser()
                while (true) {
                    val line = channel.readUTF8Line() ?: break
                    parser.feed(line)?.let(::parseLiveEvent)?.let(onPoints)
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            // 429 passes; the other 4xx will not change by asking again.
            if (e.status in 400..499 && e.status != 429) { onStatus(LiveStatus.Unavailable); return }
        } catch (_: Exception) {
            // network drop or timeout: the backoff below
        }
        onStatus(LiveStatus.Reconnecting)
        delay(backoff)
        backoff = SmartHomeRepository.nextBackoff(backoff)
    }
}
