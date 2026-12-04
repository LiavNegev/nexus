package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.api.models.BriefModule
import io.github.liavnegev.nexus.api.models.Layout
import io.github.liavnegev.nexus.api.models.LayoutBlock
import io.github.liavnegev.nexus.api.models.WidgetData
import io.github.liavnegev.nexus.api.models.GetWidgetData200Response
import io.github.liavnegev.nexus.data.NexusJson
import io.github.liavnegev.nexus.layout.BlockKind
import io.github.liavnegev.nexus.layout.Layouts
import io.github.liavnegev.nexus.layout.WidgetContent
import io.github.liavnegev.nexus.layout.Widgets
import io.github.liavnegev.nexus.ui.directionFor
import androidx.compose.ui.unit.LayoutDirection
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

private const val INST = "11111111-1111-4111-8111-111111111111"

private val LAYOUT = """
{
  "schemaVersion": 1, "columns": 12,
  "blocks": [
    {"id":"b-srv","type":"server.stats","grid":{"x":6,"y":4,"w":6,"h":2},"config":{}},
    {"id":"b-fin","type":"finance.summary","grid":{"x":0,"y":4,"w":6,"h":2},"source":{"instanceId":"$INST"},"config":{}},
    {"id":"b-head","type":"heading","grid":{"x":0,"y":0,"w":12,"h":1},"config":{"text":"Home"}},
    {"id":"b-shop","type":"shopping.list","grid":{"x":0,"y":1,"w":6,"h":4},"source":{"instanceId":"$INST"},"config":{"showChecked":true}},
    {"id":"b-cal","type":"calendar.agenda","grid":{"x":6,"y":1,"w":6,"h":4},"source":{"instanceId":"$INST"},"config":{"days":3}},
    {"id":"b-task","type":"tasks.list","grid":{"x":0,"y":3,"w":6,"h":4},"source":{"instanceId":"$INST"},"config":{"showCompleted":false}},
    {"id":"b-room","type":"smartHome.room","grid":{"x":6,"y":3,"w":6,"h":4},"source":{"instanceId":"$INST"},"config":{"roomId":"living"}},
    {"id":"b-ent","type":"smartHome.entity","grid":{"x":0,"y":5,"w":3,"h":1},"source":{"instanceId":"$INST"},"config":{"entityId":"light.desk"}},
    {"id":"b-prn","type":"printer.status","grid":{"x":3,"y":5,"w":3,"h":2},"source":{"instanceId":"$INST"},"config":{"showCamera":false}},
    {"id":"b-nut","type":"nutrition.today","grid":{"x":6,"y":5,"w":3,"h":2},"source":{"instanceId":"$INST"},"config":{}},
    {"id":"b-future","type":"weather.forecast","grid":{"x":9,"y":5,"w":3,"h":2},"config":{"city":"x"}},
    {"id":"b-brief","type":"brief","grid":{"x":0,"y":7,"w":6,"h":2},"source":{"instanceId":"$INST"},"config":{"module":"shopping"}}
  ]
}
""".trimIndent()

class LayoutAndWidgetTest {
    private fun layout() = NexusJson.decodeFromString(Layout.serializer(), LAYOUT)

    @Test fun parsesEveryBlockTypeAndUnknown() {
        val l = layout()
        assertEquals(12, l.blocks.size)
        val kinds = l.blocks.map { BlockKind.of(it.type) }.toSet()
        assertEquals(BlockKind.entries.toSet(), kinds, "all 11 schema types plus Unknown must be present")
    }

    @Test fun phoneOrderIsYThenX() {
        val ids = Layouts.phoneOrder(layout().blocks).map { it.id }
        assertEquals(
            listOf("b-head", "b-shop", "b-cal", "b-task", "b-room", "b-fin", "b-srv", "b-ent", "b-prn", "b-nut", "b-future", "b-brief"),
            ids,
        )
    }

    @Test fun phoneOrderIsLogicalSoRtlMirrorsWithoutReordering() {
        // x is start->end: the same list order is used for both directions; only the layout direction differs.
        val ordered = Layouts.phoneOrder(layout().blocks).map { it.id }
        assertEquals(ordered, Layouts.phoneOrder(layout().blocks.reversed()).map { it.id })
        assertEquals(LayoutDirection.Rtl, directionFor("he"))
        assertEquals("b-shop", ordered[1]) // x=0 (the start edge) before x=6, in LTR and RTL alike
    }

    @Test fun phoneOrderKeepsSavedOrderOnTies() {
        fun b(id: String) = NexusJson.decodeFromString(LayoutBlock.serializer(), """{"id":"$id","type":"heading","grid":{"x":0,"y":0,"w":1,"h":1}}""")
        assertEquals(listOf("a", "b", "c"), Layouts.phoneOrder(listOf(b("a"), b("b"), b("c"))).map { it.id })
    }

    private fun block(id: String) = layout().blocks.first { it.id == id }

    private val WIDGETS = """
    {"data":{
      "b-shop":{"type":"shopping.list","permission":"edit","data":{
        "items":[
          {"id":"i1","name":"Milk","emoji":"🥛","categoryId":"c1","quantity":"2","state":"needed"},
          {"id":"i2","name":"Eggs","emoji":null,"categoryId":null,"quantity":null,"state":"in_cart","extraField":1},
          {"id":"i3","name":"Old","emoji":null,"categoryId":null,"quantity":null,"state":"off"}],
        "categories":[{"id":"c1","name":"Dairy","emoji":null,"sortOrder":1}], "somethingElse": true}},
      "b-cal":{"type":"calendar.agenda","permission":"view","data":{"events":[
        {"id":"e2","calendarId":"c","title":"Later","allDay":false,"startAt":"2026-12-03T10:00:00Z","endAt":"2026-12-03T11:00:00Z"},
        {"id":"e1","calendarId":"c","title":"Sooner","description":null,"location":"Office","allDay":false,"startAt":"2026-12-02T10:00:00Z","endAt":"2026-12-02T11:00:00Z","color":"#fff","writable":true}]}},
      "b-task":{"type":"tasks.list","permission":"edit","data":{"tasks":[
        {"id":"t1","listId":"L","title":"Open","notes":null,"status":"needsAction","due":"2026-12-05","completedAt":null,"parentId":null,"position":"0001"},
        {"id":"t2","listId":"L","title":"Done","notes":null,"status":"completed","due":null,"completedAt":"2026-12-01T10:00:00Z","parentId":null,"position":"0002"}]}},
      "b-room":{"type":"smartHome.room","permission":"edit","data":{"id":"living","name":"Living room","haAreaId":"living_room","sortOrder":0,"hidden":false,"entities":[
        {"entityId":"light.desk","domain":"light","name":"Desk","state":"on","attributes":{"brightness":200},"lastChanged":"2026-12-02T08:00:00Z","actions":["turn_on","turn_off"]}]}},
      "b-ent":{"type":"smartHome.entity","permission":"view","data":
        {"entityId":"sensor.temp","domain":"sensor","name":"Temp","state":"21.5","attributes":{"unit_of_measurement":"°C"},"lastChanged":"2026-12-02T08:00:00Z","actions":[]}},
      "b-prn":{"type":"printer.status","permission":"view","data":{
        "configured":true,"source":"home_assistant","online":true,"state":"printing","jobName":"Benchy","progress":42.5,"remainingMinutes":75,
        "layer":{"current":10,"total":200},"temperatures":{"nozzle":{"current":215.0,"target":220.0},"bed":{"current":60.0,"target":60.0}},
        "ams":[{"slot":0,"color":"#ff0000","material":"PLA","remainingPct":80.0,"active":true}],
        "capabilities":{"pause":true,"resume":false,"stop":true},"camera":false,"updatedAt":"2026-12-02T08:00:00Z"}},
      "b-nut":{"type":"nutrition.today","permission":"view","data":{"calories":1200,"goals":{"calories":2000}}},
      "b-fin":{"type":"finance.summary","error":"unavailable"},
      "b-srv":{"type":"server.stats","error":"not_found"},
      "b-future":{"type":"weather.forecast","error":"unsupported"},
      "b-brief":{"type":"brief","permission":"view","data":{
        "module":"shopping","instanceId":"$INST","status":"ok","reason":null,
        "figures":[{"key":"toBuy","value":5,"unit":"count"}],
        "items":[{"text":"Coffee"},{"text":"Eggs"},{"text":"Milk"}],"more":2,
        "updatedAt":"2026-12-02T08:00:00Z","href":"/shopping?instance=$INST","refreshSeconds":60,"private":false,"detail":null,"futureField":1}}
    }}
    """.trimIndent()

    private fun widgets(): Map<String, WidgetData> = NexusJson.decodeFromString(GetWidgetData200Response.serializer(), WIDGETS).data
    private fun resolve(id: String) = Widgets.resolve(block(id), widgets()[id])

    @Test fun shopping() {
        val c = assertIs<WidgetContent.Shopping>(resolve("b-shop"))
        assertEquals(listOf("Milk", "Eggs"), c.items.map { it.name }) // 'off' items are not on the list
        assertTrue(c.canEdit)
        assertEquals("Dairy", c.categories["c1"])
    }

    @Test fun agendaSortedByStart() {
        val c = assertIs<WidgetContent.Agenda>(resolve("b-cal"))
        assertEquals(listOf("Sooner", "Later"), c.events.map { it.title })
    }

    @Test fun tasksHideCompletedAndHonourPermission() {
        val c = assertIs<WidgetContent.Tasks>(resolve("b-task"))
        assertEquals(listOf("Open"), c.tasks.map { it.title })
        assertTrue(c.canEdit)
    }

    @Test fun roomAndEntityToggleOnlyWhenListed() {
        val room = assertIs<WidgetContent.RoomW>(resolve("b-room"))
        assertEquals("turn_off", Widgets.entityToggleAction(room.room.entities.single()))
        val ro = assertIs<WidgetContent.EntityW>(resolve("b-ent"))
        assertEquals(null, Widgets.entityToggleAction(ro.entity))
    }

    @Test fun printer() {
        val c = assertIs<WidgetContent.Printer>(resolve("b-prn"))
        assertEquals(42.5, c.status.progress)
        assertEquals(215.0, c.status.temperatures.nozzle?.current)
        assertEquals("#ff0000", c.status.ams.single().color)
    }

    @Test fun heading() {
        assertEquals("Home", assertIs<WidgetContent.Heading>(Widgets.resolve(block("b-head"), null)).text)
    }

    @Test fun genericBlocksKeepRawObject() {
        val c = assertIs<WidgetContent.Generic>(resolve("b-nut"))
        assertEquals(BlockKind.NutritionToday, c.kind)
        assertTrue("calories" in c.data)
    }

    @Test fun briefWidgetDecodesTheSameBriefAsTheHomeScreen() {
        val c = assertIs<WidgetContent.BriefW>(resolve("b-brief"))
        assertEquals(BriefModule.SHOPPING, c.brief.module)
        assertEquals(5.0, c.brief.figures.single().value)
        assertEquals(listOf("Coffee", "Eggs", "Milk"), c.brief.items.map { it.text })
        assertEquals(2, c.brief.more)
    }

    @Test fun errorsAndUnknownTypesNeverCrash() {
        assertEquals(WidgetContent.Unavailable, resolve("b-fin"))
        assertEquals(WidgetContent.NotFound, resolve("b-srv"))
        assertEquals(WidgetContent.Unsupported, resolve("b-future"))
        // Unknown type with no data entry at all, and a known type whose payload is malformed.
        assertEquals(WidgetContent.Unsupported, Widgets.resolve(block("b-future"), null))
        assertEquals(WidgetContent.Unavailable, Widgets.resolve(block("b-shop"), null))
        val bad = NexusJson.decodeFromString(WidgetData.serializer(), """{"type":"printer.status","permission":"view","data":{"nope":1}}""")
        assertEquals(WidgetContent.Unavailable, Widgets.resolve(block("b-prn"), bad))
    }
}
