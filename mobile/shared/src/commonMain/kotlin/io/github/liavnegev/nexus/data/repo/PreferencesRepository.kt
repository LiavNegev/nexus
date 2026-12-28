package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.data.NavBar
import io.github.liavnegev.nexus.data.NavPrefs
import io.github.liavnegev.nexus.data.NotificationSettings
import io.github.liavnegev.nexus.data.Repository
import kotlinx.serialization.json.JsonObject

/** What the user arranges in Settings: the bottom bar and the notifications (ADR-029). A server without them answers 404. */
class PreferencesRepository(private val repo: Repository) {
    private val raw = RawApi(repo)

    suspend fun navigation(): NavBar = NavBar.fromJson(repo.tracked { repo.call<JsonObject> { raw.get("/me/navigation") } })
    suspend fun saveNavigation(prefs: NavPrefs): NavBar = NavBar.fromJson(repo.call<JsonObject> { raw.put("/me/navigation", NavBar.body(prefs)) })

    suspend fun notifications(): NotificationSettings = NotificationSettings.fromJson(repo.tracked { repo.call<JsonObject> { raw.get("/me/notifications") } })
    suspend fun saveNotifications(settings: NotificationSettings): NotificationSettings =
        NotificationSettings.fromJson(repo.call<JsonObject> { raw.put("/me/notifications", settings.body()) })
}
