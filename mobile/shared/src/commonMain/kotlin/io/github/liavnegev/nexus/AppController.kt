package io.github.liavnegev.nexus

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.api.models.MeResponse
import io.github.liavnegev.nexus.api.models.Role
import io.github.liavnegev.nexus.auth.SignInFlow
import io.github.liavnegev.nexus.data.ConnectionManager
import io.github.liavnegev.nexus.data.serverKeyFor
import io.github.liavnegev.nexus.platform.NetworkMonitor
import io.github.liavnegev.nexus.data.DisplayPrefs
import io.github.liavnegev.nexus.data.HealthCheck
import io.github.liavnegev.nexus.data.LanguageChoice
import io.github.liavnegev.nexus.data.Prefs
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.data.ResponseCache
import io.github.liavnegev.nexus.data.ServerUrl
import io.github.liavnegev.nexus.data.ServerUrlResult
import io.github.liavnegev.nexus.data.ThemeChoice
import io.github.liavnegev.nexus.data.resolveLanguage
import io.github.liavnegev.nexus.platform.BrowserLauncher
import io.github.liavnegev.nexus.platform.PlainStore
import io.github.liavnegev.nexus.platform.PlatformContext
import io.github.liavnegev.nexus.platform.SecureStore
import io.github.liavnegev.nexus.platform.deviceLanguage
import io.ktor.client.engine.HttpClientEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlin.time.Clock

sealed interface Screen {
    data object Setup : Screen
    data object SignIn : Screen
    data object Home : Screen
    data object Settings : Screen
    /** A native module page (ADR-025). [instanceId] is set for an item someone shared with the user. */
    data class Module(val destination: io.github.liavnegev.nexus.ui.modules.Destination, val instanceId: String? = null) : Screen
}

enum class SetupError { Invalid, Cleartext, Unreachable, NotNexus }

/**
 * App-wide state: where the user is, which server addresses, the token. Plain Compose state, no
 * platform view-model, so the same class runs on iOS later.
 */
class AppController(
    context: PlatformContext,
    private val scope: CoroutineScope,
    /** Ignored since ADR-025: "http only to private hosts" applies to every build (see ServerUrl). */
    @Suppress("UNUSED_PARAMETER") allowCleartext: Boolean = false,
    private val engine: HttpClientEngine? = null,
) {
    private val prefsStore = PlainStore(context, "prefs")
    private val cacheStore = PlainStore(context, "cache")
    private val secure = SecureStore(context)
    private val browser = BrowserLauncher(context)
    private val network = NetworkMonitor(context)
    val prefs = Prefs(prefsStore)

    /** All saved addresses of the one server, and which answers now (ADR-025 point 3). */
    val connection = ConnectionManager(prefs.servers, engine)

    var token: String? by mutableStateOf(secure.get(TOKEN_KEY))
        private set
    /** The address in use right now (null before the first setup). */
    val serverUrl: String? get() = connection.activeOrigin
    var language by mutableStateOf(prefs.language)
        private set
    var themeChoice by mutableStateOf(prefs.theme)
        private set
    var serverLocale by mutableStateOf(prefs.serverLocale)
        private set
    var userName: String? by mutableStateOf(null)
        private set
    /** Settings > Display, from the last /me answer (the server keeps them, ADR-021). */
    var displayPrefs by mutableStateOf(DisplayPrefs())
        private set
    var isAdmin by mutableStateOf(false)
        private set
    val backStack = mutableStateListOf<Screen>()
    var setupBusy by mutableStateOf(false)
        private set
    var setupError: SetupError? by mutableStateOf(null)
        private set
    /** Same, for "add address" in Settings. */
    var addressBusy by mutableStateOf(false)
        private set
    var addressError: SetupError? by mutableStateOf(null)
        private set

    var repository: Repository? = null
        private set

    /** In-app sign-in (ADR-025 point 2). */
    val signIn = SignInFlow(
        login = { email, password -> requireNotNull(repository) { "no server" }.mobileLogin(email, password) },
        twoFactor = { challenge, code, backup -> requireNotNull(repository) { "no server" }.mobileLoginTwoFactor(challenge, code, backup) },
        onSignedIn = { t ->
            secure.put(TOKEN_KEY, t.accessToken)
            token = t.accessToken
            userName = t.userName
            resetTo(Screen.Home)
        },
    )

    val effectiveLanguage: String
        get() = resolveLanguage(language, serverLocale, deviceLanguage())

    val screen: Screen get() = backStack.last()

    init {
        openRepository()
        backStack.add(startScreen())
        if (connection.origins.isNotEmpty()) {
            scope.launch { connection.probe() }
            network.start { scope.launch { connection.probe() } }
        }
    }

    /** Stops listening for network changes. Called when the process owner goes away. */
    fun close() { network.close(); repository?.close() }

    private fun startScreen(): Screen = when {
        connection.origins.isEmpty() -> Screen.Setup
        token == null -> Screen.SignIn
        else -> Screen.Home
    }

    private fun openRepository() {
        repository?.close()
        // The cache key is fixed at setup and is not the address, so switching address keeps the cache.
        val key = connection.origins.firstOrNull()?.let { first -> prefs.serverKey ?: serverKeyFor(first).also { prefs.serverKey = it } }
        repository = key?.let {
            Repository(
                connection = connection,
                cache = ResponseCache(cacheStore, it) { Clock.System.now().toEpochMilliseconds() },
                onUnauthorized = { handleUnauthorized() },
                token = { token },
                engine = engine,
            )
        }
    }

    private fun saveServers(list: List<String>) {
        prefs.servers = list
        connection.setOrigins(list)
    }

    /** Checks each candidate in order and returns the first that answers as Nexus, or the reason none did. */
    private suspend fun firstNexus(candidates: List<String>): Pair<String?, SetupError?> {
        var error = SetupError.Unreachable
        for (c in candidates) {
            when (Repository.checkHealth(c, engine)) {
                HealthCheck.Ok -> return c to null
                HealthCheck.NotNexus -> error = SetupError.NotNexus
                HealthCheck.Unreachable -> {}
            }
        }
        return null to error
    }

    private fun candidatesOf(input: String): Pair<List<String>?, SetupError?> = when (val r = ServerUrl.normalize(input)) {
        ServerUrlResult.Invalid -> null to SetupError.Invalid
        ServerUrlResult.CleartextNotAllowed -> null to SetupError.Cleartext
        is ServerUrlResult.Ok -> r.candidates to null
    }

    fun navigate(s: Screen) { backStack.add(s) }

    /**
     * A bottom-bar tab: the tab's page sits right on top of Home, so system back from any tab
     * returns to Home first and then leaves the app, as tab bars do on Android.
     */
    fun openTab(s: Screen) {
        backStack.clear()
        backStack.add(Screen.Home)
        if (s != Screen.Home) backStack.add(s)
    }
    fun back() { if (backStack.size > 1) backStack.removeAt(backStack.lastIndex) }

    private fun resetTo(s: Screen) { backStack.clear(); backStack.add(s) }

    // ---- server setup ----

    fun connect(input: String) {
        setupError = null
        val (candidates, bad) = candidatesOf(input)
        if (candidates == null) { setupError = bad; return }
        setupBusy = true
        scope.launch {
            val (origin, error) = firstNexus(candidates)
            setupBusy = false
            if (origin == null) { setupError = error; return@launch }
            // A different server than before: its token and cache do not apply.
            if (origin !in connection.origins) signOutLocally()
            prefs.serverKey = prefs.serverKey ?: serverKeyFor(origin)
            saveServers(if (origin in connection.origins) connection.origins else listOf(origin))
            openRepository()
            network.start { scope.launch { connection.probe() } }
            resetTo(if (token == null) Screen.SignIn else Screen.Home)
        }
    }

    /** Settings > Server addresses: adds another way to reach the same server (LAN, Tailscale, a domain). */
    fun addServer(input: String) {
        addressError = null
        val (candidates, bad) = candidatesOf(input)
        if (candidates == null) { addressError = bad; return }
        addressBusy = true
        scope.launch {
            val (origin, error) = firstNexus(candidates)
            addressBusy = false
            if (origin == null) { addressError = error; return@launch }
            if (origin !in connection.origins) saveServers(connection.origins + origin)
            connection.probe()
        }
    }

    /** Removes one address; the last one cannot be removed (use Change server). */
    fun removeServer(origin: String) {
        if (connection.origins.size <= 1 || origin !in connection.origins) return
        saveServers(connection.origins - origin)
        scope.launch { connection.probe() }
    }

    /** "Check again": probes every address now. */
    fun recheckServers() { scope.launch { connection.probe() } }

    fun clearAddressError() { addressError = null }

    fun changeServer() {
        scope.launch {
            repository?.revoke()
            signOutLocally()
            setupError = null
            resetTo(Screen.Setup)
        }
    }

    // ---- sign-in (ADR-025 point 2): the form lives in SignInFlow; these start its steps ----

    fun signInWithPassword(email: String, password: String) { scope.launch { signIn.submitPassword(email, password) } }
    fun signInWithCode(code: String?, backupCode: String?) { scope.launch { signIn.submitCode(code, backupCode) } }

    fun signOut() {
        scope.launch {
            repository?.revoke()
            signOutLocally(keepServer = true)
            resetTo(if (connection.origins.isEmpty()) Screen.Setup else Screen.SignIn)
        }
    }

    private fun handleUnauthorized() {
        // 401 from any call: the token is dead. Clear it and go to sign-in.
        if (token == null) return
        signOutLocally(keepServer = true)
        resetTo(Screen.SignIn)
    }

    private fun signOutLocally(keepServer: Boolean = false) {
        secure.remove(TOKEN_KEY)
        token = null
        userName = null
        isAdmin = false
        displayPrefs = DisplayPrefs()
        signIn.reset()
        cacheStore.clear()
        if (!keepServer) {
            saveServers(emptyList())
            prefs.serverKey = null
            prefs.serverLocale = null; serverLocale = null
            openRepository()
        }
    }

    // ---- preferences ----

    fun updateServerLocale(locale: String?) {
        if (locale != serverLocale) { prefs.serverLocale = locale; serverLocale = locale }
    }

    /** Takes what the screens need from a /me answer: name, role, display choices, server locale. */
    fun applyMe(me: MeResponse) {
        val u = me.user
        userName = u.name
        isAdmin = u.role == Role.ADMIN
        displayPrefs = DisplayPrefs(u.timeFormat, u.dateFormat, u.weekStart)
        updateServerLocale(u.locale?.value)
    }

    /**
     * A password change ends every session on the server, this app's too, and returns a new
     * token. Storing it keeps the app signed in, as the web panel keeps its own browser signed in.
     */
    fun replaceToken(newToken: String) {
        secure.put(TOKEN_KEY, newToken)
        token = newToken
    }

    /**
     * Opens a panel path (a brief's or notification's href) on its native page (ADR-025). The app
     * never sends the user to the web panel; an unknown path falls back to Home.
     */
    fun openPage(path: String) {
        val target = io.github.liavnegev.nexus.ui.modules.Destination.fromHref(path)
        if (target != null) navigate(Screen.Module(target.first, target.second)) else resetTo(Screen.Home)
    }

    /** Opens a URL in a Custom Tab. Kept only for linking a Google account (ADR-025 point 2). */
    fun openExternal(url: String) = browser.open(url)

    fun chooseLanguage(l: LanguageChoice) { prefs.language = l; language = l }
    fun chooseTheme(t: ThemeChoice) { prefs.theme = t; themeChoice = t }

    private companion object {
        const val TOKEN_KEY = "access_token"
    }
}
