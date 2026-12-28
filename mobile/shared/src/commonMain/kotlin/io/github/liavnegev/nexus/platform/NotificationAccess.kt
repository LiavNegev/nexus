package io.github.liavnegev.nexus.platform

import androidx.compose.runtime.Composable

/** Whether the phone lets this app show notifications, and the way to change it. */
interface NotificationAccess {
    val allowed: Boolean
    /** Android does not ask any more (refused before, or switched off in its settings): only its settings page helps. */
    val onlyInSettings: Boolean
    /** Asks, or opens the phone's settings page for this app when asking is no longer possible. */
    fun request()
}

/** Follows changes made in the phone's settings: it looks again whenever the app comes back to the front. [onAllowed] runs when it turns on. */
@Composable
expect fun rememberNotificationAccess(onAllowed: () -> Unit): NotificationAccess
