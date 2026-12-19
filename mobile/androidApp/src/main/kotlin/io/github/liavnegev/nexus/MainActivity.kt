package io.github.liavnegev.nexus

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.snapshotFlow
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
        setContent {
            NexusApp(controller, version, nexus.updates, onAutoUpdatesOn = { UpdateNotifier.requestPermission(this) })
        }
        // Register this phone for update pushes now and after every sign-in (registration needs the token).
        lifecycleScope.launch {
            snapshotFlow { controller.token }.distinctUntilChanged().filterNotNull().collect { PushRegistration.sync(this@MainActivity) }
        }
        handleUpdateIntent(intent)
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
