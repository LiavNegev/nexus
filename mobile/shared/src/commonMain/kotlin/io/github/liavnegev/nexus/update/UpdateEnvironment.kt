package io.github.liavnegev.nexus.update

import io.github.liavnegev.nexus.platform.KeyValueStore

/**
 * What the update code needs to know about the app's server connection. The push service and the
 * background worker run without the UI, so they read this instead of the AppController.
 */
interface UpdateEnvironment {
    /** Origin to talk to (scheme://host[:port]), or null when no server is configured. */
    suspend fun currentOrigin(): String?

    /** Bearer token of the signed-in user, or null when signed out. */
    fun token(): String?
}

/**
 * Default: reads the same stores the app uses. TODO(ADR-025): the mobile core is moving to a LIST of
 * server addresses plus an active one; wire this to that (or implement [UpdateEnvironment] on the
 * controller) so it returns the address that currently works (LAN or Tailscale).
 */
class StoreUpdateEnvironment(private val prefs: KeyValueStore, private val secure: KeyValueStore) : UpdateEnvironment {
    override suspend fun currentOrigin(): String? = prefs.get("server_url")
    override fun token(): String? = secure.get("access_token")
}

/**
 * The app's own view: the address the connection manager picked (probing again if needed, so a
 * background check works on whichever network the phone is on) and the signed-in token.
 */
class ControllerUpdateEnvironment(private val controller: () -> io.github.liavnegev.nexus.AppController) : UpdateEnvironment {
    override suspend fun currentOrigin(): String? {
        val c = controller()
        return c.connection.probe() ?: c.serverUrl
    }
    override fun token(): String? = controller().token
}
