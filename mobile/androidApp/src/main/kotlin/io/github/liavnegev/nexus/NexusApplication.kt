package io.github.liavnegev.nexus

import android.app.Application
import android.content.pm.ApplicationInfo
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import io.github.liavnegev.nexus.update.AndroidUpdatePlatform
import io.github.liavnegev.nexus.update.UpdateController
import io.github.liavnegev.nexus.notify.NoticeServices
import io.github.liavnegev.nexus.update.UpdateNotifier
import io.github.liavnegev.nexus.update.UpdateServices
import io.github.liavnegev.nexus.update.UpdateWorker
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/** Owns the app-wide controller so it survives activity recreation (rotation, theme change). */
class NexusApplication : Application() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    val controller: AppController by lazy {
        // Cleartext (http://) is allowed only in debuggable builds; the network security config enforces the same.
        val debuggable = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        AppController(this, scope, allowCleartext = debuggable).also { it.notices = NoticeServices.get(this) }
    }

    /** State holder for the Settings "Updates" block (ADR-025). */
    val updates: UpdateController by lazy {
        val services = UpdateServices.get(this)
        UpdateController(scope, services.environment, services.checker, AndroidUpdatePlatform(this), services.prefs)
    }

    override fun onCreate() {
        super.onCreate()
        val services = UpdateServices.get(this)
        scope.launch { UpdateNotifier.ensureChannel(this@NexusApplication) }
        UpdateWorker.schedulePeriodic(this, services.autoCheckEnabled())
    }
}
