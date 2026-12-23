package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.data.NexusJson
import io.github.liavnegev.nexus.data.repo.ServerOverview
import io.github.liavnegev.nexus.ui.appLogoResource
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class AppLogoTest {
    @Test
    fun every_store_app_has_a_bundled_logo() {
        listOf(
            "seerr", "jellystat", "audiobookshelf", "navidrome", "lidarr", "uptime-kuma", "ntfy", "home-assistant", "adguard-home",
            "freshrss", "it-tools", "excalidraw", "vaultwarden", "paperless-ngx", "stirling-pdf", "syncthing", "filebrowser", "home-panel",
        ).forEach { assertNotNull(appLogoResource(it), it) }
        assertEquals("app_logo_uptime_kuma", appLogoResource("uptime-kuma"))
    }

    @Test
    fun an_unknown_logo_falls_back_to_the_letter() {
        assertNull(appLogoResource("app-from-a-newer-server"))
        assertNull(appLogoResource(""))
        assertNull(appLogoResource(null))
    }

    @Test
    fun reads_the_servers_logo_choice() {
        val o = NexusJson.decodeFromString(
            ServerOverview.serializer(),
            """{"containers":[{"id":"1","name":"a","icon":{"kind":"icon","slug":"sonarr"}},{"id":"2","name":"b","icon":{"kind":"emoji","value":"📦"}},{"id":"3","name":"c"}],
               "stackIcons":{"immich":{"kind":"icon","slug":"immich"}}}""",
        )
        assertEquals(listOf("sonarr", null, null), o.containers.map { it.icon?.slug })
        assertEquals("📦", o.containers[1].icon?.value)
        assertEquals("immich", o.stackIcons["immich"]?.slug)
    }
}
