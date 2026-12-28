package io.github.liavnegev.nexus

import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.snapshotFlow
import androidx.core.view.WindowCompat
import androidx.lifecycle.lifecycleScope
import io.github.liavnegev.nexus.notify.PhoneNotices
import io.github.liavnegev.nexus.update.PushRegistration
import io.github.liavnegev.nexus.update.UpdateNotifier
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val nexus get() = application as NexusApplication
    private val controller get() = nexus.controller

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val version = packageManager.getPackageInfo(packageName, 0).versionName ?: ""
        // Create the controller here, outside any snapshot: its constructor writes Compose state,
        // which is forbidden inside snapshotFlow's read-only snapshot (that crashed the app on start).
        val app = controller
        // A new launch of the window (not a rotation or a return from the background) shows the
        // startup splash again, even when the process was still alive.
        if (savedInstanceState == null) app.startLaunch()
        setContent {
            // The status and navigation bar icons follow the app's theme (light icons on the dark
            // theme), not only the phone's, since the theme can be chosen in the app; light over
            // the black startup splash.
            val dark = io.github.liavnegev.nexus.theme.isDark(app.themeChoice) || app.launching
            LaunchedEffect(dark) {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            NexusApp(app, version, nexus.updates, onAutoUpdatesOn = { UpdateNotifier.requestPermission(this) })
        }
        // Register this phone for update pushes now and after every sign-in (registration needs the token).
        lifecycleScope.launch {
            snapshotFlow { app.token }.distinctUntilChanged().filterNotNull().collect { PushRegistration.sync(this@MainActivity) }
        }
        // The system back gesture/button walks the app's own back stack (module -> Home) and only
        // leaves the app from the first screen; without this it closed the app from any page.
        val back = object : OnBackPressedCallback(false) {
            override fun handleOnBackPressed() = app.back()
        }
        onBackPressedDispatcher.addCallback(this, back)
        lifecycleScope.launch {
            snapshotFlow { app.backStack.size > 1 }.collect { back.isEnabled = it }
        }
        handleUpdateIntent(intent)
        handleNoticeIntent(intent)
        // The black launch window (launch_window) stays behind the app's own splash, then gives way
        // to the theme background so it never peeks out behind the app during transitions.
        lifecycleScope.launch {
            snapshotFlow { app.launching }.first { !it }
            window.setBackgroundDrawableResource(R.color.nexus_bg)
        }
        // Android 12+: the system removes its splash (black, no icon) at the app's first frame, which
        // is the app's own splash on the same black, so it can go at once.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            splashScreen.setOnExitAnimationListener { view -> view.remove() }
        }
    }

    // Back after a few minutes away: the controller refreshes the open page silently.
    override fun onStart() {
        super.onStart()
        controller.onForeground()
        // Also catches up what the background could not do: a sign-in from before this version, a permission just given.
        if (controller.token != null) controller.notices?.sync() else controller.notices?.clear()
    }
    override fun onStop() { controller.onBackground(); super.onStop() }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // First "was the app away too long" (which may go to Home), then the page the notification asks for.
        controller.onForeground()
        handleUpdateIntent(intent)
        handleNoticeIntent(intent)
    }

    /** A tap on a reminder or an alert opens its page. The path can only name a page of this app. */
    private fun handleNoticeIntent(intent: Intent?) {
        if (intent?.getBooleanExtra(PhoneNotices.EXTRA_OPEN, false) != true) return
        intent.removeExtra(PhoneNotices.EXTRA_OPEN)
        controller.openFromNotification(intent.getStringExtra(PhoneNotices.EXTRA_PATH))
    }

    /** The "update available" notification opens Settings and checks again, so Install is one tap away. */
    private fun handleUpdateIntent(intent: Intent?) {
        if (intent?.getBooleanExtra("open_update", false) != true) return
        intent.removeExtra("open_update")
        if (controller.token != null && controller.screen != Screen.Settings) controller.navigate(Screen.Settings)
        nexus.updates.check()
    }
}
