package io.github.liavnegev.nexus.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** What the bottom bar can hold, in its default order. Same list and names as packages/core/src/preferences.ts. */
enum class NavItem(val id: String) {
    HOME("home"), CALENDAR("calendar"), TASKS("tasks"), FINANCE("finance"), NUTRITION("nutrition"), SHOPPING("shopping"),
    SERVER("server"), APPS("apps"), SMART_HOME("smartHome"), PRINTER("printer"), SHARED("shared"), ADMIN("admin"), SETTINGS("settings");

    /** Never hidden: from Settings everything hidden can be brought back. */
    val locked: Boolean get() = this == SETTINGS

    companion object {
        fun of(id: String?): NavItem? = entries.firstOrNull { it.id == id }
    }
}

/** The user's bar: [order] always holds every item (a hidden one keeps its place), [hidden] never a locked one. */
data class NavPrefs(val order: List<NavItem> = NavItem.entries, val hidden: Set<NavItem> = emptySet()) {
    val isDefault: Boolean get() = this == NavPrefs()

    /** What this user can arrange: the items they have, hidden ones included. */
    fun listed(available: Set<NavItem>): List<NavItem> = order.filter { it in available }

    /** The bar itself. */
    fun visible(available: Set<NavItem>): List<NavItem> = listed(available).filter { it !in hidden }

    fun withHidden(item: NavItem, hide: Boolean): NavPrefs =
        if (item.locked) this else copy(hidden = if (hide) hidden + item else hidden - item)

    /**
     * Moves the item at [from] to [to], both places in [listed]. Items the user does not have now
     * keep their own places, so a module that comes back is where it was.
     */
    fun moved(available: Set<NavItem>, from: Int, to: Int): NavPrefs {
        val items = listed(available)
        if (from !in items.indices || to !in items.indices || from == to) return this
        val next = items.toMutableList().apply { add(to, removeAt(from)) }.iterator()
        return copy(order = order.map { if (it in available) next.next() else it })
    }

    companion object {
        /** Tolerant, with the server's rules: an unknown item is dropped, a missing one lands after the item it follows by default. */
        fun of(order: List<String>, hidden: List<String>): NavPrefs {
            val known = order.mapNotNull { NavItem.of(it) }.distinct().toMutableList()
            NavItem.entries.forEachIndexed { index, item ->
                if (item in known) return@forEachIndexed
                val before = NavItem.entries.take(index).lastOrNull { it in known }
                known.add(if (before == null) 0 else known.indexOf(before) + 1, item)
            }
            return NavPrefs(known, hidden.mapNotNull { NavItem.of(it) }.filterNot { it.locked }.toSet())
        }
    }
}

/** The answer of /me/navigation: the arrangement and which items this user has. */
data class NavBar(val prefs: NavPrefs, val available: Set<NavItem>) {
    /** For the phone's saved copy, in the answer's own shape. */
    fun toJson(): JsonObject = JsonObject(body(prefs, always = true) + ("available" to ids(available)))

    companion object {
        fun fromJson(json: JsonObject): NavBar = NavBar(
            NavPrefs.of(strings(json["order"]), strings(json["hidden"])),
            strings(json["available"]).mapNotNull { NavItem.of(it) }.toSet() + NavItem.SETTINGS,
        )

        /** The PUT body. The default bar goes out as empty lists, so it stays the default if the server's default changes one day. */
        fun body(prefs: NavPrefs, always: Boolean = false): JsonObject {
            val empty = prefs.isDefault && !always
            return JsonObject(mapOf("order" to ids(if (empty) emptyList() else prefs.order), "hidden" to ids(if (empty) emptyList() else prefs.hidden)))
        }

        private fun ids(items: Collection<NavItem>) = JsonArray(items.map { JsonPrimitive(it.id) })
        private fun strings(e: JsonElement?): List<String> = (e as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
    }
}

/** Where a dragged row lands: rows are equally high, so the distance in whole rows decides. */
fun dropIndex(from: Int, offsetPx: Float, rowPx: Int, count: Int): Int =
    if (rowPx <= 0 || count == 0) from else (from + kotlin.math.round(offsetPx / rowPx).toInt()).coerceIn(0, count - 1)
