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
import io.github.liavnegev.nexus.update.PushRegistration
import io.github.liavnegev.nexus.update.UpdateNotifier
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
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
        setContent {
            // The status and navigation bar icons follow the app's theme (light icons on the dark
            // theme), not only the phone's, since the theme can be chosen in the app.
            val dark = io.github.liavnegev.nexus.theme.isDark(app.themeChoice)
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
        // The launch window's tile (splash_window, Android 8-11) has done its job once the app draws;
        // a plain background avoids it peeking out behind the app during transitions.
        window.setBackgroundDrawableResource(R.color.nexus_bg)
        // Android 12+: the system removes its splash at the app's first frame. Fade it out instead
        // of cutting, so it hands over to the app (or its skeleton) the way the web splash does. The
        // fade follows the phone's animation scale, so "Remove animations" makes it instant.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            splashScreen.setOnExitAnimationListener { view ->
                view.animate().alpha(0f).setDuration(220L).withEndAction { view.remove() }.start()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleUpdateIntent(intent)
    }

    /** The "update available" notification opens Settings and checks again, so Install is one tap away. */
    private fun handleUpdateIntent(intent: Intent?) {
        if (intent?.getBooleanExtra("open_update", false) != true) return
        intent.removeExtra("open_update")
        if (controller.token != null && controller.screen != Screen.Settings) controller.navigate(Screen.Settings)
        nexus.updates.check()
    }
}
