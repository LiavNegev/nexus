package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.api.models.ShareableModule
import io.github.liavnegev.nexus.data.repo.Ago
import io.github.liavnegev.nexus.data.repo.AppField
import io.github.liavnegev.nexus.data.repo.AppJob
import io.github.liavnegev.nexus.data.repo.FieldValue
import io.github.liavnegev.nexus.data.repo.InviteRow
import io.github.liavnegev.nexus.data.repo.InviteStatus
import io.github.liavnegev.nexus.data.repo.Localized
import io.github.liavnegev.nexus.data.repo.AppInstall
import io.github.liavnegev.nexus.data.repo.StoreApp
import io.github.liavnegev.nexus.data.repo.agoOf
import io.github.liavnegev.nexus.data.repo.anyJobActive
import io.github.liavnegev.nexus.data.repo.appAddress
import io.github.liavnegev.nexus.data.repo.defaultFieldValues
import io.github.liavnegev.nexus.data.repo.destinationOf
import io.github.liavnegev.nexus.data.repo.filterApps
import io.github.liavnegev.nexus.data.repo.hostOf
import io.github.liavnegev.nexus.data.repo.installFormValid
import io.github.liavnegev.nexus.data.repo.inviteDays
import io.github.liavnegev.nexus.data.repo.inviteEmailOk
import io.github.liavnegev.nexus.data.repo.inviteStatus
import io.github.liavnegev.nexus.data.repo.isInstalled
import io.github.liavnegev.nexus.data.repo.isJobActive
import io.github.liavnegev.nexus.data.repo.paramCount
import io.github.liavnegev.nexus.data.repo.paramText
import io.github.liavnegev.nexus.data.repo.parsePort
import io.github.liavnegev.nexus.data.repo.uninstallNameOk
import io.github.liavnegev.nexus.ui.modules.Destination
import kotlinx.serialization.json.JsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun app(id: String, name: String, category: String = "tools", job: AppJob? = null, install: AppInstall? = null, he: String = "", en: String = "") =
    StoreApp(id = id, name = name, category = category, job = job, install = install, tagline = Localized(he = he, en = en), description = Localized(he = he, en = en))

class AppsLogicTest {
    @Test fun jobsAreActiveWhileQueuedOrRunning() {
        assertTrue(isJobActive(AppJob("1", status = "queued")))
        assertTrue(isJobActive(AppJob("1", status = "running")))
        assertFalse(isJobActive(AppJob("1", status = "done")))
        assertFalse(isJobActive(AppJob("1", status = "failed")))
        assertFalse(isJobActive(null))
        assertTrue(anyJobActive(listOf(app("a", "A"), app("b", "B", job = AppJob("1", status = "running")))))
    }

    @Test fun filtersByCategoryAndSearch() {
        val apps = listOf(app("p", "Plex", "media", en = "movies"), app("h", "Homebridge", "home", he = "בית חכם", en = "smart home"), app("n", "Nextcloud", "files"))
        assertEquals(listOf("p"), filterApps(apps, "media", "", "en").map { it.id })
        assertEquals(listOf("h"), filterApps(apps, null, "בית", "he").map { it.id })
        assertEquals(listOf("n"), filterApps(apps, null, " NEXT ", "en").map { it.id })
        assertEquals(3, filterApps(apps, null, "", "en").size)
    }

    @Test fun installedMeansAnInstallThatDidNotFail() {
        assertFalse(isInstalled(app("a", "A")))
        assertTrue(isInstalled(app("a", "A", install = AppInstall(status = "running"))))
        assertFalse(isInstalled(app("a", "A", install = AppInstall(status = "failed"))))
    }

    @Test fun buildsAnAppAddressOnTheServersHost() {
        assertEquals("192.168.1.100", hostOf("http://192.168.1.100:3080/api/v1"))
        assertEquals("nexus.example.com", hostOf("https://nexus.example.com/api/v1"))
        assertEquals("[fd7a::1]", hostOf("http://[fd7a::1]:3080/api/v1"))
        assertEquals("http://192.168.1.100:8096", appAddress("http://192.168.1.100:3080/api/v1", 8096))
    }

    @Test fun installFormDefaultsAndValidation() {
        val fields = listOf(
            AppField("name", "string", default = JsonPrimitive("home")),
            AppField("pw", "password", minLength = 8),
            AppField("tls", "boolean", default = JsonPrimitive(true)),
        )
        val values = defaultFieldValues(fields)
        assertEquals(FieldValue.Text("home"), values["name"])
        assertEquals(FieldValue.Text(""), values["pw"])
        assertEquals(FieldValue.Flag(true), values["tls"])
        assertFalse(installFormValid(fields, values))
        assertTrue(installFormValid(fields, values + ("pw" to FieldValue.Text("12345678"))))
        assertFalse(installFormValid(fields, values + ("pw" to FieldValue.Text("1234567"))))
    }

    @Test fun portAndNameChecks() {
        assertTrue(parsePort("").getOrNull() == null && parsePort("").isSuccess)
        assertEquals(8080, parsePort("8080").getOrNull())
        assertTrue(parsePort("80").isFailure)
        assertTrue(parsePort("70000").isFailure)
        assertTrue(uninstallNameOk(false, "", "Plex"))
        assertFalse(uninstallNameOk(true, "plexx", "Plex"))
        assertTrue(uninstallNameOk(true, " plex ", "Plex"))
    }
}

class AdminLogicTest {
    private fun invite(used: String? = null, expires: String) = InviteRow(id = "i", usedAt = used, expiresAt = expires)

    @Test fun inviteStatusIsUsedExpiredOrOpen() {
        val now = kotlin.time.Instant.parse("2026-12-19T12:00:00Z").toEpochMilliseconds()
        assertEquals(InviteStatus.Used, inviteStatus(invite(used = "2026-12-18T00:00:00Z", expires = "2027-01-01T00:00:00Z"), now))
        assertEquals(InviteStatus.Expired, inviteStatus(invite(expires = "2026-12-18T00:00:00Z"), now))
        assertEquals(InviteStatus.Open, inviteStatus(invite(expires = "2026-12-25T00:00:00Z"), now))
    }

    @Test fun inviteFormChecks() {
        assertTrue(inviteEmailOk(""))
        assertTrue(inviteEmailOk(" a@b.co "))
        assertFalse(inviteEmailOk("nope"))
        assertEquals(7, inviteDays("7"))
        assertNull(inviteDays("0"))
        assertNull(inviteDays("31"))
        assertNull(inviteDays(""))
    }
}

class NotificationsLogicTest {
    @Test fun readsParams() {
        val p = mapOf("name" to JsonPrimitive("plex"), "count" to JsonPrimitive(3), "code" to JsonPrimitive(137))
        assertEquals("plex", paramText(p, "name"))
        assertEquals("137", paramText(p, "code"))
        assertEquals("", paramText(p, "missing"))
        assertEquals(3, paramCount(p))
        assertEquals(0, paramCount(emptyMap()))
    }

    @Test fun agoUsesCoarseUnits() {
        val now = 10_000_000_000L
        assertEquals(Ago(Ago.Unit.Now, 0), agoOf(now, now - 30_000))
        assertEquals(Ago(Ago.Unit.Minute, 5), agoOf(now, now - 5 * 60_000))
        assertEquals(Ago(Ago.Unit.Hour, 3), agoOf(now, now - 3 * 3_600_000))
        assertEquals(Ago(Ago.Unit.Day, 2), agoOf(now, now - 2 * 86_400_000))
        assertEquals(Ago(Ago.Unit.Date, 0), agoOf(now, now - 9 * 86_400_000))
    }
}

class SharingLogicTest {
    @Test fun sharedItemOpensItsModulePageWithTheInstance() {
        assertEquals(Destination.CALENDAR to "abc", destinationOf(ShareableModule.CALENDAR, "/calendar?instance=abc", "zzz"))
        // A href without ?instance= falls back to the share's instance.
        assertEquals(Destination.SHOPPING to "inst", destinationOf(ShareableModule.SHOPPING, "/shopping", "inst"))
        // No usable href: from the module id.
        assertEquals(Destination.SMART_HOME to "inst", destinationOf(ShareableModule.SMART_HOME, null, "inst"))
        assertEquals(Destination.TASKS to "inst", destinationOf(ShareableModule.TASKS, "/unknown-page", "inst"))
    }
}
