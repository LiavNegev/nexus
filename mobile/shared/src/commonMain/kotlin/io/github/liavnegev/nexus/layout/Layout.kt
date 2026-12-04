package io.github.liavnegev.nexus.layout

import io.github.liavnegev.nexus.api.models.Brief
import io.github.liavnegev.nexus.api.models.CalendarEvent
import io.github.liavnegev.nexus.api.models.Entity
import io.github.liavnegev.nexus.api.models.LayoutBlock
import io.github.liavnegev.nexus.api.models.ListCalendarEvents200Response
import io.github.liavnegev.nexus.api.models.ListTasks200Response
import io.github.liavnegev.nexus.api.models.PrinterStatus
import io.github.liavnegev.nexus.api.models.Room
import io.github.liavnegev.nexus.api.models.ShoppingItem
import io.github.liavnegev.nexus.api.models.ShoppingState
import io.github.liavnegev.nexus.api.models.Task
import io.github.liavnegev.nexus.api.models.WidgetData
import io.github.liavnegev.nexus.data.NexusJson
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject

/** Block types from contracts/layout.schema.json. Anything else is [Unknown]. */
enum class BlockKind(val wire: String) {
    Heading("heading"),
    ShoppingList("shopping.list"),
    CalendarAgenda("calendar.agenda"),
    TasksList("tasks.list"),
    SmartHomeRoom("smartHome.room"),
    SmartHomeEntity("smartHome.entity"),
    PrinterStatus("printer.status"),
    NutritionToday("nutrition.today"),
    FinanceSummary("finance.summary"),
    ServerStats("server.stats"),
    Brief("brief"),
    Unknown("");

    companion object {
        fun of(type: String): BlockKind = entries.firstOrNull { it.wire == type && it != Unknown } ?: Unknown
    }
}

object Layouts {
    /**
     * Phone order: reading order by grid.y, then grid.x. x is logical (start -> end), so in an RTL
     * locale the same order reads right-to-left with no special casing here; the layout direction
     * does the mirroring. Ties keep their saved order (stable sort).
     */
    fun phoneOrder(blocks: List<LayoutBlock>): List<LayoutBlock> =
        blocks.sortedWith(compareBy<LayoutBlock>({ it.grid.y }, { it.grid.x }))
}

/** What a block renders, after combining the layout block with its entry in /widgets/data. */
sealed interface WidgetContent {
    data class Heading(val text: String) : WidgetContent
    data class Shopping(val items: List<ShoppingItem>, val categories: Map<String, String>, val showChecked: Boolean, val canEdit: Boolean) : WidgetContent
    data class Agenda(val events: List<CalendarEvent>) : WidgetContent
    data class Tasks(val tasks: List<Task>, val canEdit: Boolean) : WidgetContent
    data class RoomW(val room: Room, val canEdit: Boolean) : WidgetContent
    data class EntityW(val entity: Entity, val canEdit: Boolean) : WidgetContent
    data class Printer(val status: PrinterStatus) : WidgetContent
    /** A module brief (ADR-020) placed in a space; same card body as the home screen. */
    data class BriefW(val brief: Brief) : WidgetContent

    /** nutrition.today / finance.summary / server.stats: shape not fixed by the contract yet. */
    data class Generic(val kind: BlockKind, val data: JsonObject) : WidgetContent

    data object Unsupported : WidgetContent
    data object Unavailable : WidgetContent
    data object NotFound : WidgetContent
}

object Widgets {
    fun resolve(block: LayoutBlock, data: WidgetData?): WidgetContent {
        val kind = BlockKind.of(block.type)
        if (kind == BlockKind.Unknown) return WidgetContent.Unsupported
        if (kind == BlockKind.Heading) {
            val text = (block.config?.get("text") as? JsonPrimitive)?.contentOrNull ?: block.title.orEmpty()
            return WidgetContent.Heading(text)
        }
        if (data == null) return WidgetContent.Unavailable
        when (data.error) {
            WidgetData.Error.NOT_FOUND -> return WidgetContent.NotFound
            WidgetData.Error.UNAVAILABLE -> return WidgetContent.Unavailable
            WidgetData.Error.UNSUPPORTED -> return WidgetContent.Unsupported
            null -> {}
        }
        val payload = data.data ?: return WidgetContent.Unavailable
        val canEdit = data.permission == WidgetData.Permission.EDIT || data.permission == WidgetData.Permission.OWNER
        val cfg = block.config
        return try {
            when (kind) {
                BlockKind.ShoppingList -> {
                    val s = NexusJson.decodeFromJsonElement(ShoppingState.serializer(), payload)
                    val showChecked = (cfg?.get("showChecked") as? JsonPrimitive)?.booleanOrNull ?: false
                    val onList = s.items.filter { it.state != ShoppingItem.State.OFF }
                    WidgetContent.Shopping(
                        items = onList.filter { showChecked || it.state != ShoppingItem.State.IN_CART },
                        categories = s.categories.associate { it.id to it.name },
                        showChecked = showChecked,
                        canEdit = canEdit,
                    )
                }
                BlockKind.CalendarAgenda -> {
                    val e = NexusJson.decodeFromJsonElement(ListCalendarEvents200Response.serializer(), payload)
                    WidgetContent.Agenda(e.events.sortedBy { it.startAt })
                }
                BlockKind.TasksList -> {
                    val t = NexusJson.decodeFromJsonElement(ListTasks200Response.serializer(), payload)
                    val showCompleted = (cfg?.get("showCompleted") as? JsonPrimitive)?.booleanOrNull ?: false
                    val listId = (cfg?.get("taskListId") as? JsonPrimitive)?.contentOrNull
                    WidgetContent.Tasks(
                        t.tasks.filter { (listId == null || it.listId == listId) && (showCompleted || it.status != Task.Status.COMPLETED) },
                        canEdit,
                    )
                }
                BlockKind.SmartHomeRoom -> WidgetContent.RoomW(NexusJson.decodeFromJsonElement(Room.serializer(), payload), canEdit)
                BlockKind.SmartHomeEntity -> WidgetContent.EntityW(NexusJson.decodeFromJsonElement(Entity.serializer(), payload), canEdit)
                BlockKind.PrinterStatus -> WidgetContent.Printer(NexusJson.decodeFromJsonElement(PrinterStatus.serializer(), payload))
                BlockKind.Brief -> WidgetContent.BriefW(NexusJson.decodeFromJsonElement(Brief.serializer(), payload))
                BlockKind.NutritionToday, BlockKind.FinanceSummary, BlockKind.ServerStats -> WidgetContent.Generic(kind, payload.jsonObject)
                else -> WidgetContent.Unsupported
            }
        } catch (e: Exception) {
            // A payload that does not match the contract must never take the screen down.
            WidgetContent.Unavailable
        }
    }

    /** The action a switch should run: "toggle" if listed, else turn_on/turn_off, else null (view-only). */
    fun entityToggleAction(e: Entity): String? = when {
        "toggle" in e.actions -> "toggle"
        e.state == "on" && "turn_off" in e.actions -> "turn_off"
        e.state != "on" && "turn_on" in e.actions -> "turn_on"
        else -> null
    }

    fun intOf(o: JsonObject, key: String): Int? = (o[key] as? JsonPrimitive)?.intOrNull
}
