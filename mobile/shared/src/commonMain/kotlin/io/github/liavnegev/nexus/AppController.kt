package io.github.liavnegev.nexus

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.api.models.MeResponse
import io.github.liavnegev.nexus.api.models.Role
import io.github.liavnegev.nexus.auth.AuthCallback
import io.github.liavnegev.nexus.auth.Pkce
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
enum class SignInError { State, Generic }

/**
 * App-wide state: where the user is, which server, the token. Plain Compose state, no
 * platform view-model, so the same class runs on iOS later.
 */
class AppController(
    context: PlatformContext,
    private val scope: CoroutineScope,
    val allowCleartext: Boolean,
    private val engine: HttpClientEngine? = null,
) {
    private val prefsStore = PlainStore(context, "prefs")
    private val cacheStore = PlainStore(context, "cache")
    private val secure = SecureStore(context)
    private val browser = BrowserLauncher(context)
    val prefs = Prefs(prefsStore)

    var token: String? = secure.get(TOKEN_KEY)
        private set
    var serverUrl: String? by mutableStateOf(prefs.serverUrl)
        private set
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
    var signInBusy by mutableStateOf(false)
        private set
    var signInError: SignInError? by mutableStateOf(null)
        private set

    var repository: Repository? = null
        private set

    val effectiveLanguage: String
        get() = resolveLanguage(language, serverLocale, deviceLanguage())

    val screen: Screen get() = backStack.last()

    init {
        openRepository()
        backStack.add(startScreen())
    }

    private fun startScreen(): Screen = when {
        serverUrl == null -> Screen.Setup
        token == null -> Screen.SignIn
        else -> Screen.Home
    }

    private fun scopeKey(url: String) = url.filter { it.isLetterOrDigit() }.takeLast(40)

    private fun openRepository() {
        repository?.close()
        val url = serverUrl
        repository = url?.let {
            Repository(
                serverUrl = it,
                cache = ResponseCache(cacheStore, scopeKey(it)) { Clock.System.now().toEpochMilliseconds() },
                onUnauthorized = { handleUnauthorized() },
                token = { token },
                engine = engine,
            )
        }
    }

    fun navigate(s: Screen) { backStack.add(s) }
    fun back() { if (backStack.size > 1) backStack.removeAt(backStack.lastIndex) }

    private fun resetTo(s: Screen) { backStack.clear(); backStack.add(s) }

    // ---- server setup ----

    fun connect(input: String) {
        setupError = null
        when (val r = ServerUrl.normalize(input, allowCleartext)) {
            ServerUrlResult.Invalid -> setupError = SetupError.Invalid
            ServerUrlResult.CleartextNotAllowed -> setupError = SetupError.Cleartext
            is ServerUrlResult.Ok -> {
                setupBusy = true
                scope.launch {
                    val res = Repository.checkHealth(r.url, engine)
                    setupBusy = false
                    when (res) {
                        HealthCheck.Ok -> {
                            if (serverUrl != r.url) { signOutLocally() }
                            prefs.serverUrl = r.url
                            serverUrl = r.url
                            openRepository()
                            resetTo(if (token == null) Screen.SignIn else Screen.Home)
                        }
                        HealthCheck.NotNexus -> setupError = SetupError.NotNexus
                        HealthCheck.Unreachable -> setupError = SetupError.Unreachable
                    }
                }
            }
        }
    }

    fun changeServer() {
        scope.launch {
            repository?.revoke()
            signOutLocally()
            setupError = null
            resetTo(Screen.Setup)
        }
    }

    // ---- sign-in (ADR-008) ----

    fun startSignIn() {
        val url = serverUrl ?: return
        signInError = null
        val verifier = Pkce.newVerifier()
        val state = Pkce.newState()
        // Kept in the encrypted store: the OS may kill the app while the browser is in front.
        secure.put(PENDING_KEY, "$verifier|$state")
        signInBusy = true
        browser.open(Pkce.authorizeUrl(url, Pkce.challenge(verifier), state))
    }

    fun cancelSignInWait() { signInBusy = false }

    /** Called with the full `nexus://auth?...` URI by the platform entry point. */
    fun handleAuthUri(uri: String) {
        val cb = AuthCallback.parse(uri) ?: return
        val pending = secure.get(PENDING_KEY)
        secure.remove(PENDING_KEY)
        val repo = repository
        val verifier = pending?.substringBefore('|')
        val expectedState = pending?.substringAfter('|', "")
        if (cb.code == null || cb.error != null || repo == null || verifier == null) {
            signInBusy = false; signInError = SignInError.Generic; return
        }
        if (cb.state == null || cb.state != expectedState) {
            signInBusy = false; signInError = SignInError.State; return
        }
        signInBusy = true
        scope.launch {
            try {
                val t = repo.exchangeCode(cb.code, verifier)
                secure.put(TOKEN_KEY, t.accessToken)
                token = t.accessToken
                userName = t.user.name
                signInBusy = false
                resetTo(Screen.Home)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                signInBusy = false
                signInError = SignInError.Generic
            }
        }
    }

    fun signOut() {
        scope.launch {
            repository?.revoke()
            signOutLocally()
            resetTo(if (serverUrl == null) Screen.Setup else Screen.SignIn)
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
        secure.remove(PENDING_KEY)
        token = null
        userName = null
        isAdmin = false
        displayPrefs = DisplayPrefs()
        signInBusy = false
        cacheStore.clear()
        if (!keepServer) {
            prefs.serverUrl = null; serverUrl = null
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

    /** Opens a panel page (a brief's href) natively when the app has that screen, else on the web. */
    fun openOnWeb(path: String) {
        io.github.liavnegev.nexus.ui.modules.Destination.fromHref(path)?.let { (d, instance) ->
            navigate(Screen.Module(d, instance)); return
        }
        val url = serverUrl ?: return
        browser.open(url.trimEnd('/') + "/" + path.trimStart('/'))
    }

    /** Opens a URL in a Custom Tab. Kept only for linking a Google account (ADR-025 point 2). */
    fun openExternal(url: String) = browser.open(url)

    fun chooseLanguage(l: LanguageChoice) { prefs.language = l; language = l }
    fun chooseTheme(t: ThemeChoice) { prefs.theme = t; themeChoice = t }

    private companion object {
        const val TOKEN_KEY = "access_token"
        const val PENDING_KEY = "pkce_pending"
    }
}
