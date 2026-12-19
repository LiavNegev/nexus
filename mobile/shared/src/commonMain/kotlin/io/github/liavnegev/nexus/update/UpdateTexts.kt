package io.github.liavnegev.nexus.update

import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.update_notification_channel
import io.github.liavnegev.nexus.resources.update_notification_text
import io.github.liavnegev.nexus.resources.update_notification_title
import org.jetbrains.compose.resources.getString

/** Strings for the system notification, which lives outside Compose (the resource class is internal to :shared). */
object UpdateTexts {
    suspend fun channelName(): String = getString(Res.string.update_notification_channel)
    suspend fun notificationTitle(versionName: String): String = getString(Res.string.update_notification_title, versionName)
    suspend fun notificationText(): String = getString(Res.string.update_notification_text)
}
