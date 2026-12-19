package io.github.liavnegev.nexus.m1

import io.github.liavnegev.nexus.data.repo.ShopCategory
import io.github.liavnegev.nexus.data.repo.ShopItem
import io.github.liavnegev.nexus.data.repo.ShoppingData
import io.github.liavnegev.nexus.ui.modules.shopping.PendingOp
import io.github.liavnegev.nexus.ui.modules.shopping.ShoppingLogic
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ShoppingLogicTest {
    private val dairy = ShopCategory("c1", "Dairy", sortOrder = 1)
    private val veg = ShopCategory("c0", "Veg", sortOrder = 0)
    private fun item(id: String, name: String, cat: String? = null, state: String = "needed") = ShopItem(id, name, categoryId = cat, state = state)
    private val data = ShoppingData(
        categories = listOf(dairy, veg),
        items = listOf(
            item("1", "Milk", "c1"), item("2", "Apple", "c0"), item("3", "Cheese", "c1", "in_cart"),
            item("4", "Butter", "c1"), item("5", "Soap"), item("6", "Old", "c0", "off"),
        ),
    )

    @Test fun groupsFollowWalkingOrderAndCartItemsSink() {
        val groups = ShoppingLogic.groups(data)
        assertEquals(listOf("Veg", "Dairy", null), groups.map { it.category?.name })
        assertEquals(listOf("Butter", "Milk", "Cheese"), groups[1].items.map { it.name })
        assertEquals(listOf("Soap"), groups[2].items.map { it.name })
        assertEquals(1, groups[0].items.size) // the "off" item is not on the list
    }

    @Test fun pendingChangesShowImmediatelyAndReplaceOlderOnes() {
        val q = ShoppingLogic.enqueue(ShoppingLogic.enqueue(emptyList(), "1", "in_cart"), "1", "needed")
        assertEquals(listOf(PendingOp("1", "needed")), q)
        val shown = ShoppingLogic.applyPending(data, listOf(PendingOp("1", "in_cart")))
        assertEquals("in_cart", shown.items.first { it.id == "1" }.state)
        assertEquals(2, ShoppingLogic.inCartCount(shown))
        assertEquals(5, ShoppingLogic.onListCount(shown))
    }

    @Test fun searchAndKnownNameIgnoreCase() {
        assertEquals(listOf("Milk"), ShoppingLogic.search(data.items, " MIL ").map { it.name })
        assertEquals(6, ShoppingLogic.search(data.items, "").size)
        assertEquals("1", ShoppingLogic.known(data, "milk")?.id)
        assertNull(ShoppingLogic.known(data, "  "))
    }

    @Test fun movingASectionSwapsNeighboursOnly() {
        assertEquals(listOf("b", "a", "c"), ShoppingLogic.moved(listOf("a", "b", "c"), 0, 1))
        assertNull(ShoppingLogic.moved(listOf("a", "b", "c"), 0, -1))
        assertNull(ShoppingLogic.moved(listOf("a", "b", "c"), 2, 1))
    }
}
