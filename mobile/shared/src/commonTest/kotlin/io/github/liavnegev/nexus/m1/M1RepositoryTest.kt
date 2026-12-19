package io.github.liavnegev.nexus.m1

import io.github.liavnegev.nexus.FakeStore
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.data.ResponseCache
import io.github.liavnegev.nexus.data.repo.CalendarRepository
import io.github.liavnegev.nexus.data.repo.ShoppingRepository
import io.github.liavnegev.nexus.data.repo.TasksRepository
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.toByteArray
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

private val JSON = headersOf(HttpHeaders.ContentType, "application/json")

class M1RepositoryTest {
    private val seen = mutableListOf<HttpRequestData>()
    private val bodies = mutableListOf<String>()

    private fun repo(answer: (HttpRequestData) -> Pair<HttpStatusCode, String>): Repository {
        val engine = MockEngine { req ->
            seen += req
            bodies += String(req.body.toByteArray())
            val (status, body) = answer(req)
            respond(body, status, JSON)
        }
        return Repository("http://192.0.2.10:3180", ResponseCache(FakeStore(), "s") { 1L }, {}, { "tok" }, engine)
    }

    private val shopping = """{"categories":[{"id":"c1","name":"Dairy","emoji":null,"displayEmoji":"🥛","sortOrder":0}],
        "items":[{"id":"i1","name":"Milk","emoji":null,"displayEmoji":"🥛","categoryId":"c1","quantity":"2","state":"needed","fixedCycleDays":null,"learnedCycleDays":7,"purchaseCount":3,"lastPurchasedAt":null,"dueAt":null,"isDue":true,"extra":1}]}"""

    @Test fun shoppingReadsTheRichStateAndPassesTheInstance() = runTest {
        val r = ShoppingRepository(repo { HttpStatusCode.OK to shopping }, "inst-1")
        val loaded = r.load()
        assertEquals("🥛", loaded.value.items.single().displayEmoji)
        assertTrue(loaded.value.items.single().isDue)
        assertEquals("inst-1", seen.single().url.parameters["instance"])
        assertEquals("/api/v1/shopping", seen.single().url.encodedPath)
    }

    @Test fun shoppingWritesUseTheRightVerbsAndExplicitNulls() = runTest {
        val r = ShoppingRepository(repo { HttpStatusCode.OK to shopping }, null)
        r.setState("i1", "in_cart")
        r.edit("i1", "Milk", null, null, null)
        r.finish()
        r.reorderCategories(listOf("a", "b"))
        r.add("Egg", null, "c1", knownName = true)
        assertEquals(listOf(HttpMethod.Patch, HttpMethod.Patch, HttpMethod.Post, HttpMethod.Put, HttpMethod.Post), seen.map { it.method })
        assertEquals("""{"state":"in_cart"}""", bodies[0])
        assertEquals("""{"name":"Milk","emoji":null,"categoryId":null,"cycleDays":null}""", bodies[1])
        assertEquals("/api/v1/shopping/finish", seen[2].url.encodedPath)
        assertEquals("""{"order":["a","b"]}""", bodies[3])
        assertEquals("""{"name":"Egg","quantity":null}""", bodies[4]) // a known name keeps its section: no categoryId sent
    }

    @Test fun duplicateNameSurfacesAs409NameTaken() = runTest {
        val r = ShoppingRepository(repo { HttpStatusCode.Conflict to """{"error":"name_taken"}""" }, null)
        val e = assertFailsWith<ApiException> { r.add("Milk", null, null, false) }
        assertEquals(409, e.status)
        assertEquals("name_taken", e.code)
    }

    @Test fun tasksNotConnectedIsReadable() = runTest {
        val r = TasksRepository(repo { HttpStatusCode.Conflict to """{"error":"scope_missing"}""" }, null)
        val e = assertFailsWith<ApiException> { r.lists() }
        assertEquals("scope_missing", e.code)
    }

    @Test fun taskEditSendsNullsToClearFields() = runTest {
        val task = """{"id":"t1","listId":"l1","title":"A","notes":null,"status":"needsAction","due":null,"completedAt":null,"parentId":null,"position":"0001"}"""
        val r = TasksRepository(repo { req -> if (req.method == HttpMethod.Delete) HttpStatusCode.NoContent to "" else HttpStatusCode.OK to task }, null)
        val t = r.createTask("l1", "A")
        r.edit(t, "A", null, null, "l2")
        r.moveAfter(t, null)
        r.delete(t)
        assertEquals("""{"title":"A","notes":null,"due":null,"moveToListId":"l2"}""", bodies[1])
        assertEquals("""{"previousTaskId":null}""", bodies[2])
        assertEquals(HttpMethod.Delete, seen[3].method)
        assertEquals("/api/v1/tasks/lists/l1/tasks/t1", seen[3].url.encodedPath)
    }

    @Test fun calendarReadsServerFieldNamesAndSendsScope() = runTest {
        val events = """{"events":[{"id":"e1","calendarId":"c","title":"Dentist","allDay":false,"start":"2026-12-20T07:00:00.000Z","end":"2026-12-20T08:00:00.000Z","startDate":null,"endDate":null,"recurring":true,"htmlLink":null,"colorId":"3"}]}"""
        val r = CalendarRepository(repo { req -> if (req.method == HttpMethod.Delete) HttpStatusCode.OK to """{"ok":true}""" else HttpStatusCode.OK to events }, null)
        val e = r.events("2026-12-01T00:00:00Z", "2026-12-31T00:00:00Z").value.events.single()
        assertTrue(e.isRecurring)
        assertEquals("2026-12-20T07:00:00.000Z", e.startIso)
        r.delete("e1", wholeSeries = true)
        assertEquals("all", seen.last().url.parameters["scope"])
        assertEquals(HttpMethod.Delete, seen.last().method)
    }

    @Test fun calendarStateParsesAccountAndCalendars() = runTest {
        val state = """{"account":{"status":"needs_auth","lastError":"x","lastSyncAt":null,"redirectUri":"","serverClient":true},
            "calendars":[{"id":"c","name":"Me","color":"#33b679","isPrimary":true,"writable":true,"selected":true}],
            "serverClient":{"configured":true,"redirectUri":"https://n.example/api/v1/calendar/oauth/callback"}}"""
        val r = CalendarRepository(repo { HttpStatusCode.OK to state }, null)
        val s = r.state().value
        assertEquals("needs_auth", s.account!!.status)
        assertTrue(s.calendars.single().isPrimary)
        assertTrue(s.serverClient.configured)
    }
}
