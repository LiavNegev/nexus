package io.github.liavnegev.nexus.ui.modules.shopping

import io.github.liavnegev.nexus.data.repo.ShopCategory
import io.github.liavnegev.nexus.data.repo.ShopItem
import io.github.liavnegev.nexus.data.repo.ShopItemState
import io.github.liavnegev.nexus.data.repo.ShoppingData

/** A check or uncheck that has not reached the server yet. */
data class PendingOp(val id: String, val state: String)

/** One section of the shopping list: [category] null = items without a section. */
data class ShopGroup(val category: ShopCategory?, val items: List<ShopItem>)

/** Pure list logic of the Shopping page, kept free of Compose so it can be tested. */
object ShoppingLogic {
    /** Shows queued check-offs on top of what the server last said. */
    fun applyPending(data: ShoppingData, pending: List<PendingOp>): ShoppingData {
        if (pending.isEmpty()) return data
        val states = pending.associate { it.id to it.state }
        return data.copy(items = data.items.map { item -> states[item.id]?.let { item.copy(state = it) } ?: item })
    }

    /** Queues [state] for [id], replacing an older queued change of the same item. */
    fun enqueue(pending: List<PendingOp>, id: String, state: String): List<PendingOp> =
        pending.filter { it.id != id } + PendingOp(id, state)

    /**
     * What is on the list, by section in walking order, then items without a section. Within a
     * section the items still to pick up come first, what is in the cart sinks to the bottom.
     */
    fun groups(data: ShoppingData): List<ShopGroup> {
        val onList = data.items.filter { it.state != ShopItemState.OFF }
        val ordered = data.categories.sortedBy { it.sortOrder }
        val sections: List<ShopCategory?> = ordered + listOf<ShopCategory?>(null)
        return sections.map { category ->
            val inSection = onList.filter { item ->
                if (category == null) item.categoryId == null || ordered.none { it.id == item.categoryId } else item.categoryId == category.id
            }
            ShopGroup(
                category,
                inSection.sortedWith(compareBy<ShopItem> { it.state == ShopItemState.IN_CART }.thenBy { it.name.lowercase() }),
            )
        }.filter { it.items.isNotEmpty() }
    }

    fun onListCount(data: ShoppingData) = data.items.count { it.state != ShopItemState.OFF }
    fun inCartCount(data: ShoppingData) = data.items.count { it.state == ShopItemState.IN_CART }
    fun due(data: ShoppingData) = data.items.filter { it.isDue }

    /** The catalog filtered by a search text (case-insensitive substring of the name). */
    fun search(items: List<ShopItem>, query: String): List<ShopItem> {
        val needle = query.trim().lowercase()
        return if (needle.isEmpty()) items else items.filter { it.name.lowercase().contains(needle) }
    }

    /** The catalog item with this name (case-insensitive), if any: a known name keeps its section. */
    fun known(data: ShoppingData, name: String): ShopItem? {
        val n = name.trim().lowercase()
        return if (n.isEmpty()) null else data.items.firstOrNull { it.name.lowercase() == n }
    }

    /** New order of section ids after moving [index] by [delta] (null when it cannot move). */
    fun moved(order: List<String>, index: Int, delta: Int): List<String>? {
        val target = index + delta
        if (index !in order.indices || target !in order.indices) return null
        val next = order.toMutableList()
        next[index] = order[target]
        next[target] = order[index]
        return next
    }
}
