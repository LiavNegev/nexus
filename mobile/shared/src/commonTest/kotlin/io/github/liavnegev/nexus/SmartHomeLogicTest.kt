package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.api.models.Entity
import io.github.liavnegev.nexus.api.models.Room
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.data.ResponseCache
import io.github.liavnegev.nexus.data.repo.SmartHomeRepository
import io.github.liavnegev.nexus.data.repo.SseParser
import io.github.liavnegev.nexus.data.repo.decodeEntity
import io.github.liavnegev.nexus.data.repo.fmt1
import io.github.liavnegev.nexus.data.repo.mergeEntity
import io.github.liavnegev.nexus.data.repo.num
import io.github.liavnegev.nexus.data.repo.reorderRooms
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private fun ent(id: String, state: String = "off", attrs: Map<String, kotlinx.serialization.json.JsonElement> = emptyMap()) =
    Entity(entityId = id, domain = id.substringBefore('.'), name = id, state = state, attributes = attrs, lastChanged = "2026-01-01T00:00:00Z", actions = emptyList())

private fun room(id: String, order: Int, vararg e: Entity) = Room(id = id, name = id, haAreaId = null, sortOrder = order, hidden = false, entities = e.toList())

class SmartHomeLogicTest {
    @Test fun sseParserHandlesEventsCommentsAndMultilineData() {
        val p = SseParser()
        assertNull(p.feed(": heartbeat"))
        assertNull(p.feed(""))
        assertNull(p.feed("event: state"))
        assertNull(p.feed("data: {\"a\":1}"))
        val ev = p.feed("")!!
        assertEquals("state", ev.event)
        assertEquals("{\"a\":1}", ev.data)
        p.feed("data:one\r"); p.feed("data: two")
        val m = p.feed("")!!
        assertEquals("message", m.event)
        assertEquals("one\ntwo", m.data)
    }

    @Test fun mergeEntityReplacesOnlyTheMatchingEntity() {
        val rooms = listOf(room("a", 0, ent("light.x"), ent("light.y")), room("b", 1, ent("switch.z")))
        val merged = mergeEntity(rooms, ent("light.x", "on"))
        assertEquals("on", merged[0].entities[0].state)
        assertEquals("off", merged[0].entities[1].state)
        assertEquals("off", merged[1].entities[0].state)
    }

    @Test fun reorderRenumbersAndReturnsOnlyChangedRooms() {
        val rooms = listOf(room("a", 0), room("b", 1), room("c", 5))
        assertEquals(listOf("b" to 0, "a" to 1, "c" to 2), reorderRooms(rooms, 1, -1))
        assertEquals(emptyList(), reorderRooms(rooms, 0, -1))
    }

    @Test fun attributeAndNumberHelpers() {
        val e = ent("light.x", attrs = mapOf("brightness" to JsonPrimitive(128), "name" to JsonPrimitive("12")))
        assertEquals(128.0, e.num("brightness"))
        assertNull(e.num("name")) // a string is not a number
        assertEquals("21.5", fmt1(21.5)); assertEquals("22", fmt1(22.0)); assertEquals("–", fmt1(null))
        assertNull(decodeEntity("not json"))
    }

    @Test fun backoffDoublesUpToTheCap() {
        assertEquals(2_000L, SmartHomeRepository.nextBackoff(1_000))
        assertEquals(30_000L, SmartHomeRepository.nextBackoff(20_000))
    }

    @Test fun streamReadsStateEventsFromTheServer() = runTest {
        val body = ": hi\n\nevent: state\ndata: {\"entityId\":\"light.x\",\"domain\":\"light\",\"name\":\"X\",\"state\":\"on\",\"attributes\":{},\"lastChanged\":\"t\",\"actions\":[\"turn_off\"]}\n\n"
        var path: String? = null
        val engine = MockEngine { req -> path = req.url.encodedPath + "?" + req.url.encodedQuery; respond(body, HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "text/event-stream")) }
        val repo = Repository("http://192.0.2.10:3180", ResponseCache(FakeStore(), "s") { 0 }, {}, { "tok" }, engine)
        val seen = mutableListOf<Entity>()
        var opened = false
        val job = launch {
            SmartHomeRepository(repo, "inst1").stream({ opened = true }, {}, { seen += it; this.coroutineContext.cancel() })
        }
        job.join()
        assertEquals("/api/v1/smart-home/events?instance=inst1", path)
        assertEquals(true, opened)
        assertEquals("on", seen.single().state)
    }
}
