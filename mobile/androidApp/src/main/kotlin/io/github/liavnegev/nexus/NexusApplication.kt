package io.github.liavnegev.nexus

import android.app.Application
import android.content.pm.ApplicationInfo
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** Owns the app-wide controller so it survives activity recreation (rotation, theme change). */
class NexusApplication : Application() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    val controller: AppController by lazy {
        // Cleartext (http://) is allowed only in debuggable builds; the network security config enforces the same.
        val debuggable = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        AppController(this, scope, allowCleartext = debuggable)
    }
}
