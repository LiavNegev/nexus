package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import io.ktor.http.HttpMethod
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive

/** Item states as the server stores them. */
object ShopItemState {
    const val OFF = "off"
    const val NEEDED = "needed"
    const val IN_CART = "in_cart"
}

/**
 * The shopping state as the server really sends it (apps/web `getShoppingData`): the contract's
 * ShoppingItem is the thin version, the panel also gets the emoji to draw, the reminder cycle
 * and whether the item is due. Defaults keep an older server readable.
 */
@Serializable
data class ShopCategory(
    val id: String,
    val name: String,
    val emoji: String? = null,
    val displayEmoji: String? = null,
    val sortOrder: Int = 0,
)

@Serializable
data class ShopItem(
    val id: String,
    val name: String,
    val emoji: String? = null,
    val displayEmoji: String? = null,
    val categoryId: String? = null,
    val quantity: String? = null,
    val state: String = ShopItemState.OFF,
    val fixedCycleDays: Int? = null,
    val learnedCycleDays: Int? = null,
    val purchaseCount: Int = 0,
    val lastPurchasedAt: String? = null,
    val dueAt: String? = null,
    val isDue: Boolean = false,
)

@Serializable
data class ShoppingData(val categories: List<ShopCategory> = emptyList(), val items: List<ShopItem> = emptyList())

/** Shopping calls for one instance (`null` = the user's own). Every write answers with the fresh state. */
class ShoppingRepository(repo: Repository, private val instance: String?) {
    private val repo = repo
    private val raw = M1Raw(repo)

    private suspend fun send(method: HttpMethod, path: String, body: kotlinx.serialization.json.JsonElement? = null) =
        repo.call { raw.send<ShoppingData>(method, "/shopping$path", instance, body) }

    suspend fun load(): Loaded<ShoppingData> =
        repo.cached("shopping.state.${instance ?: "own"}", ShoppingData.serializer()) { raw.send(HttpMethod.Get, "/shopping", instance) }

    suspend fun setState(id: String, state: String): ShoppingData = send(HttpMethod.Patch, "/items/$id", jsonOf("state" to state))

    suspend fun add(name: String, quantity: String?, categoryId: String?, knownName: Boolean): ShoppingData =
        send(
            HttpMethod.Post, "/items",
            // A name already in the catalog keeps its section; the picker only applies to new items.
            if (knownName) jsonOf("name" to name, "quantity" to quantity) else jsonOf("name" to name, "quantity" to quantity, "categoryId" to categoryId),
        )

    /** [emoji] null = automatic, [cycleDays] null = learned. */
    suspend fun edit(id: String, name: String, emoji: String?, categoryId: String?, cycleDays: Int?): ShoppingData =
        send(HttpMethod.Patch, "/items/$id", jsonOf("name" to name, "emoji" to emoji, "categoryId" to categoryId, "cycleDays" to cycleDays))

    suspend fun delete(id: String): ShoppingData = send(HttpMethod.Delete, "/items/$id")

    /** "I still have it": postpones the reminder. */
    suspend fun snooze(id: String): ShoppingData = send(HttpMethod.Post, "/items/$id/snooze", jsonOf())

    /** Ends the trip: what is in the cart is recorded as bought and leaves the list. */
    suspend fun finish(): ShoppingData = send(HttpMethod.Post, "/finish", jsonOf())

    suspend fun createCategory(name: String): ShoppingData = send(HttpMethod.Post, "/categories", jsonOf("name" to name))

    suspend fun renameCategory(id: String, name: String): ShoppingData = send(HttpMethod.Patch, "/categories/$id", jsonOf("name" to name))

    /** [emoji] null = automatic. */
    suspend fun setCategoryEmoji(id: String, emoji: String?): ShoppingData = send(HttpMethod.Patch, "/categories/$id", jsonOf("emoji" to emoji))

    suspend fun deleteCategory(id: String): ShoppingData = send(HttpMethod.Delete, "/categories/$id")

    suspend fun reorderCategories(order: List<String>): ShoppingData =
        send(HttpMethod.Put, "/categories", jsonOf("order" to JsonArray(order.map { JsonPrimitive(it) })))
}
