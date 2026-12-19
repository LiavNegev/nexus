package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.models.Entity
import io.github.liavnegev.nexus.api.models.Room
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull

/** One parsed Server-Sent Event. */
data class SseEvent(val event: String, val data: String)

/**
 * Line-by-line parser for `text/event-stream`: `event:` and `data:` fields, a blank line ends an
 * event, lines starting with `:` (heartbeats) are ignored. Multiple `data:` lines join with `\n`.
 */
class SseParser {
    private var event: String? = null
    private val data = StringBuilder()
    private var hasData = false

    /** Feed one line (without its line terminator); returns an event when the line completes one. */
    fun feed(rawLine: String): SseEvent? {
        val line = rawLine.trimEnd('\r')
        if (line.isEmpty()) {
            val out = if (hasData) SseEvent(event ?: "message", data.toString()) else null
            event = null; data.clear(); hasData = false
            return out
        }
        if (line.startsWith(":")) return null
        val colon = line.indexOf(':')
        val field = if (colon < 0) line else line.substring(0, colon)
        var value = if (colon < 0) "" else line.substring(colon + 1)
        if (value.startsWith(" ")) value = value.substring(1)
        when (field) {
            "event" -> event = value
            "data" -> { if (hasData) data.append('\n'); data.append(value); hasData = true }
        }
        return null
    }
}

/** Replaces the entity with the same id in every room. */
fun mergeEntity(rooms: List<Room>, entity: Entity): List<Room> = rooms.map { room ->
    if (room.entities.any { it.entityId == entity.entityId })
        room.copy(entities = room.entities.map { if (it.entityId == entity.entityId) entity else it })
    else room
}

fun Entity.num(name: String): Double? = (attributes[name] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
fun Entity.strings(name: String): List<String> = (attributes[name] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
fun Entity.text(name: String): String? = (attributes[name] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
fun Entity.can(action: String): Boolean = action in actions

/** The room is Home Assistant's catch-all with the server's English name, which the app localizes. */
fun Room.isUnassigned(): Boolean = id == "unassigned" && name == "Unassigned"

/**
 * After moving the room at [index] by [delta], the (roomId, new sortOrder) pairs that changed:
 * orders are renumbered 0..n-1 and only rooms whose number changed are returned.
 */
fun reorderRooms(rooms: List<Room>, index: Int, delta: Int): List<Pair<String, Int>> {
    val target = index + delta
    if (index !in rooms.indices || target !in rooms.indices) return emptyList()
    val order = rooms.toMutableList()
    val moved = order.removeAt(index)
    order.add(target, moved)
    return order.mapIndexedNotNull { position, room -> if (room.sortOrder != position) room.id to position else null }
}

/** Rounds to one decimal and drops a trailing ".0" (no String.format in common code). */
fun fmt1(v: Double?): String {
    if (v == null) return "–"
    val r = kotlin.math.round(v * 10) / 10
    return if (r == kotlin.math.floor(r)) r.toLong().toString() else r.toString()
}
