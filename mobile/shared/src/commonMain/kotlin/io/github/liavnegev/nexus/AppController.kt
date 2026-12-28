package io.github.liavnegev.nexus

import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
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
import io.github.liavnegev.nexus.data.NavBar
import io.github.liavnegev.nexus.data.NexusJson
import io.github.liavnegev.nexus.data.NotificationSettings
import io.github.liavnegev.nexus.data.Prefs
import io.github.liavnegev.nexus.data.SavedDoc
import io.github.liavnegev.nexus.data.repo.PreferencesRepository
import io.github.liavnegev.nexus.notify.ServerNotice
import io.github.liavnegev.nexus.ui.tabScreens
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
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject
import kotlin.time.Clock
import io.github.liavnegev.nexus.ui.modules.Destination
import io.github.liavnegev.nexus.data.ViewState
import io.github.liavnegev.nexus.data.REOPEN_WINDOW_MS

sealed interface Screen {
    data object Setup : Screen
    data object SignIn : Screen
    data object Home : Screen
    data object Settings : Screen
    /** A page inside Settings. */
    data object BottomBarSettings : Screen
    data object NotificationSettings : Screen
    /** A native module page (ADR-025). [instanceId] is set for an item someone shared with the user. */
    data class Module(val destination: io.github.liavnegev.nexus.ui.modules.Destination, val instanceId: String? = null) : Screen
}

enum class SetupError { Invalid, Cleartext, Unreachable, NotNexus }

/** What the platform does for the notifications while the app is closed (ADR-029); none in tests. */
interface BackgroundNotices {
    /** Signed in, back in front, or the settings changed: ask the server now and set the alarms again. */
    fun sync()
    /** Signed out: no alarm, no notification and nothing saved stays behind. */
    fun clear()
    /** The open app has read the list: what was read leaves the phone's shade. */
    fun onList(list: List<ServerNotice>)
}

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
    /** Each screen's last mode and the last screen, on this phone (data/ViewState.kt). */
    val viewState = ViewState(PlainStore(context, "view")) { now() }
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
    var displayPrefs by mutableStateOf(prefs.display)
        private set
    var isAdmin by mutableStateOf(false)
        private set
    val backStack = mutableStateListOf<Screen>()
    var notices: BackgroundNotices? = null

    /** The bottom bar as the user arranged it; starts with the phone's copy, so the bar is right from the first frame. */
    var navBar: SavedDoc<NavBar>? by mutableStateOf(null)
        private set
    var notificationSettings: SavedDoc<NotificationSettings>? by mutableStateOf(null)
        private set
    /** The active modules, for the bar of a server that does not know /me/navigation. */
    var activeModules: List<String>? by mutableStateOf(null)
    /** The bottom bar's pages, in its order. */
    val tabs: List<Screen> by derivedStateOf { tabScreens(navBar?.value, activeModules, isAdmin) }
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

    /*
     * Keeping the data fresh without empty screens (the web's components/live-data.tsx). Each
     * bump of [refreshTick] makes the open page reload its data silently (ModuleScaffold's
     * onRefresh, Home's cards): every REFRESH_EVERY_MS while the app is in front, on coming back
     * after AWAY_MS, when the server answers again after being out of reach, and on
     * pull-to-refresh ([refreshing] then keeps the page loader on the page until the data is in; PullRefresh.kt).
     */
    var refreshTick by mutableIntStateOf(0)
        private set
    var refreshing by mutableStateOf(false)
        private set
    /** The startup splash is on screen (app launch only; see ui/Splash.kt). */
    var launching by mutableStateOf(true)
    /** The hidden screens under the splash have started loading (ui/Splash.kt PreloadScreens). */
    var preloadReady by mutableStateOf(false)
    /** Bumped by the splash's Retry: the preload starts over. */
    var launchGeneration by mutableIntStateOf(0)
        private set
    private var lastRefreshMs = now()
    private var inFront = true
    private var backgroundAtMs = 0L

    /** In-app sign-in (ADR-025 point 2). */
    val signIn = SignInFlow(
        login = { email, password -> requireNotNull(repository) { "no server" }.mobileLogin(email, password) },
        twoFactor = { challenge, code, backup -> requireNotNull(repository) { "no server" }.mobileLoginTwoFactor(challenge, code, backup) },
        onSignedIn = { t ->
            secure.put(TOKEN_KEY, t.accessToken)
            token = t.accessToken
            userName = t.userName
            navBar?.refresh()
            resetTo(Screen.Home)
            notices?.sync()
        },
    )

    val effectiveLanguage: String
        get() = resolveLanguage(language, serverLocale, deviceLanguage())

    val screen: Screen get() = backStack.last()

    /** The entry reopened from the last visit, until it has proved to still exist. */
    private var restored: Screen.Module? = null
    private var lastTouchMs = 0L

    init {
        openRepository()
        backStack.add(startScreen())
        if (screen == Screen.Home) reopenLastScreen()
        if (connection.origins.isNotEmpty()) {
            scope.launch { connection.probe() }
            network.start { onNetworkChange() }
        }
        scope.launch { keepFresh() }
    }

    /** The 5-minute refresh, and while offline a health check every OFFLINE_PROBE_MS. */
    private suspend fun keepFresh() {
        while (true) {
            delay(OFFLINE_PROBE_MS)
            val repo = repository ?: continue
            if (!inFront || token == null || launching) continue
            // In use: the 3 hours count from here even if the phone kills the app without telling it.
            if (now() - lastTouchMs >= TOUCH_EVERY_MS) touchScreen()
            if (repo.offline) { if (serverAnswers()) refreshAll() }
            else if (now() - lastRefreshMs >= REFRESH_EVERY_MS) refreshAll()
        }
    }

    private suspend fun serverAnswers(): Boolean {
        connection.probe()
        val url = serverUrl ?: return false
        return Repository.checkHealth(url, engine) == HealthCheck.Ok
    }

    private fun onNetworkChange() {
        scope.launch {
            connection.probe()
            if (repository?.offline == true && token != null && serverAnswers()) refreshAll()
        }
    }

    /** A new launch of the app's window (MainActivity without saved state): show the splash again. */
    fun startLaunch() {
        launching = true; preloadReady = false
        // The process outlived the window: same rule as a cold start.
        if (homeIfAwayTooLong()) backgroundAtMs = 0L
    }

    /** The splash's Retry: look for the server again and start the preload over. */
    fun retryLaunch() {
        repository?.tryOnline()
        scope.launch { connection.probe() }
        preloadReady = false
        launchGeneration++
    }

    /** The activity came to the front (MainActivity.onStart). */
    fun onForeground() {
        inFront = true
        homeIfAwayTooLong()
        if (backgroundAtMs > 0 && now() - backgroundAtMs >= AWAY_MS && token != null && !launching) refreshAll()
        backgroundAtMs = 0L // handled: a second call (a notification tap, then onStart) does nothing
    }

    /** The activity went to the background (MainActivity.onStop). */
    fun onBackground() { inFront = false; backgroundAtMs = now(); if (token != null) touchScreen() }

    // ---- the last screen: reopened within REOPEN_WINDOW_MS, Home after that ----

    private fun touchScreen() { lastTouchMs = now(); viewState.touchScreen() }

    private fun homeIfAwayTooLong(): Boolean {
        if (token == null || backgroundAtMs <= 0 || now() - backgroundAtMs < REOPEN_WINDOW_MS) return false
        if (backStack.size > 1) openTab(Screen.Home)
        return true
    }

    private fun saveScreen() {
        if (token == null) return
        when (val s = screen) {
            Screen.Home -> viewState.saveScreen(HOME_PAGE, null)
            Screen.Settings, Screen.BottomBarSettings, Screen.NotificationSettings -> viewState.saveScreen(SETTINGS_PAGE, null)
            is Screen.Module -> viewState.saveScreen(s.destination.name, s.instanceId)
            else -> return
        }
        lastTouchMs = now()
    }

    /** Puts the last screen on top of Home, so back works as if the user had walked there. */
    private fun reopenLastScreen() {
        val last = viewState.recentScreen() ?: return
        if (last.page == SETTINGS_PAGE) { backStack.add(Screen.Settings); return }
        val d = Destination.entries.firstOrNull { it.name == last.page } ?: return
        val s = Screen.Module(d, last.instanceId)
        // A container's or an app's own page sits on its list.
        if (isDetail(last.instanceId)) backStack.add(Screen.Module(d))
        backStack.add(s)
        restored = s
    }

    /** "container:<name>" and "app:<id>" are pages inside a module, not a shared instance. */
    private fun isDetail(instanceId: String?) = instanceId?.contains(':') == true

    /**
     * Startup has read what this account can open: leaves a reopened page that is not among them
     * (a module turned off, admin rights gone, a share revoked). Null = not known (offline).
     */
    fun checkRestored(allowed: List<Destination>?, instances: Set<String>?) {
        val s = restored ?: return
        val shared = s.instanceId?.takeIf { !isDetail(it) }
        val gone = (allowed != null && s.destination !in allowed) || (shared != null && instances != null && shared !in instances)
        if (gone) { restored = null; if (screen == s) openTab(Screen.Home) }
        else if (!isDetail(s.instanceId)) restored = null
    }

    /** A detail page found its item missing. Only a reopened page steps back by itself. */
    fun restoredIsGone(instanceId: String?) {
        val s = restored ?: return
        if (s.instanceId != instanceId) return
        restored = null
        if (screen == s) back()
    }

    /**
     * Reloads the open page's data. Silent (old data stays) unless [manual], which shows the
     * page loader on the page until every read has answered. Either way it tries the server
     * again even if it was out of reach.
     */
    fun refreshAll(manual: Boolean = false) {
        val repo = repository ?: return
        if (token == null) return
        if (manual && refreshing) return
        repo.tryOnline()
        lastRefreshMs = now()
        if (manual) refreshing = true // before the tick: pages read it to tell a pull from a silent refresh
        refreshTick++
        if (!manual) return
        scope.launch {
            val start = now()
            delay(150) // let the page start its reads
            // Done when no read has run for two looks in a row: one read may start the next.
            var quiet = 0
            while (quiet < 2 && now() - start < MANUAL_REFRESH_CAP_MS) {
                quiet = if (repo.inFlight > 0) 0 else quiet + 1
                delay(50)
            }
            val left = MANUAL_REFRESH_MIN_MS - (now() - start)
            if (left > 0) delay(left)
            refreshing = false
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
        openSettingsDocs()
    }

    private fun openSettingsDocs() {
        navBar?.close(); notificationSettings?.close()
        navBar = null; notificationSettings = null
        val api = PreferencesRepository(repository ?: return)
        val saved = ResponseCache(cacheStore, prefs.serverKey ?: return) { now() }
        navBar = SavedDoc(
            scope,
            initial = saved.get(NAV_CACHE)?.let { try { NavBar.fromJson(NexusJson.parseToJsonElement(it.body).jsonObject) } catch (_: Exception) { null } },
            load = { api.navigation() },
            save = { api.saveNavigation(it.prefs) },
            onServer = { bar, _ -> saved.put(NAV_CACHE, bar.toJson().toString()) },
        )
        notificationSettings = SavedDoc(
            scope, null, { api.notifications() }, { api.saveNotifications(it) },
            onServer = { _, changed -> if (changed) notices?.sync() },
        )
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

    // Every move between screens marks an entry: the new page's first reads come from memory
    // when fresh (Repository.cached), so it opens at once with no loader and no request.
    fun navigate(s: Screen) { repository?.markEntry(); backStack.add(s); saveScreen() }

    /**
     * A bottom-bar tab: the tab's page sits right on top of Home, so system back from any tab
     * returns to Home first and then leaves the app, as tab bars do on Android.
     */
    fun openTab(s: Screen) {
        repository?.markEntry()
        backStack.clear()
        backStack.add(Screen.Home)
        if (s != Screen.Home) backStack.add(s)
        saveScreen()
    }
    fun back() { if (backStack.size > 1) { repository?.markEntry(); backStack.removeAt(backStack.lastIndex); saveScreen() } }

    private fun resetTo(s: Screen) { repository?.markEntry(); backStack.clear(); backStack.add(s); saveScreen() }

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
        prefs.display = displayPrefs
        signIn.reset()
        // The account's data must not outlive the session: saved answers on disk and in memory.
        cacheStore.clear()
        viewState.clear()
        activeModules = null
        openSettingsDocs()
        notices?.clear()
        restored = null
        repository?.clearMemory()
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
        prefs.display = displayPrefs
        updateServerLocale(u.locale?.value)
    }

    /**
     * A password change ends every session on the server, this app's too, and returns a new
     * token. Storing it keeps the app signed in, as the web panel keeps its own browser signed in.
     */
    fun replaceToken(newToken: String) {
        secure.put(TOKEN_KEY, newToken)
        token = newToken
        notices?.sync() // a check that was running with the old token has shown nothing
    }

    /**
     * Opens a panel path (a brief's or notification's href) on its native page (ADR-025). The app
     * never sends the user to the web panel; an unknown path falls back to Home.
     */
    fun openPage(path: String) {
        val target = io.github.liavnegev.nexus.ui.modules.Destination.fromHref(path)
        if (target != null) navigate(Screen.Module(target.first, target.second)) else resetTo(Screen.Home)
    }

    /** A tap on a notification: its page opens on top of Home, as from the bar. Without a page of its own, the list opens. */
    fun openFromNotification(path: String?) {
        if (token == null) return
        val target = path?.let { Destination.fromHref(it) }
        openTab(if (target != null) Screen.Module(target.first, target.second) else Screen.Module(Destination.NOTIFICATIONS))
    }

    /** Opens a URL in a Custom Tab. Kept only for linking a Google account (ADR-025 point 2). */
    fun openExternal(url: String) = browser.open(url)

    fun chooseLanguage(l: LanguageChoice) { prefs.language = l; language = l }
    fun chooseTheme(t: ThemeChoice) { prefs.theme = t; themeChoice = t }

    private companion object {
        const val TOKEN_KEY = "access_token"
        const val REFRESH_EVERY_MS = 5 * 60_000L
        const val TOUCH_EVERY_MS = 60_000L
        const val HOME_PAGE = "home"
        const val SETTINGS_PAGE = "settings"
        const val NAV_CACHE = "navigation"
        const val AWAY_MS = 3 * 60_000L
        const val OFFLINE_PROBE_MS = 15_000L
        const val MANUAL_REFRESH_MIN_MS = 700L
        const val MANUAL_REFRESH_CAP_MS = 20_000L
        fun now() = Clock.System.now().toEpochMilliseconds()
    }
}
