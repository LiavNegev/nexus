package io.github.liavnegev.nexus.update

import android.content.Context
import androidx.core.content.pm.PackageInfoCompat
import io.github.liavnegev.nexus.platform.PlainStore
import io.github.liavnegev.nexus.platform.SecureStore
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout

/** Process-wide pieces shared by the worker, the push service and the controller. */
class UpdateServices private constructor(context: Context) {
    private val app = context.applicationContext
    val prefs = PlainStore(app, "prefs")
    // Same address list and token as the app (ADR-025 point 3), not a single stored URL.
    val environment: UpdateEnvironment = ControllerUpdateEnvironment { (app as io.github.liavnegev.nexus.NexusApplication).controller }
    val http = HttpClient(OkHttp) {
        install(HttpTimeout) { requestTimeoutMillis = 20_000; connectTimeoutMillis = 8_000 }
    }
    val checker = UpdateChecker(http)
    val registrar = DeviceRegistrar(http, environment)

    fun installedVersionCode(): Long {
        val info = app.packageManager.getPackageInfo(app.packageName, 0)
        return PackageInfoCompat.getLongVersionCode(info) // info.longVersionCode needs Android 9
    }

    fun installedVersionName(): String =
        app.packageManager.getPackageInfo(app.packageName, 0).versionName ?: ""

    /** True unless the user switched automatic checks off (the same key the controller writes). */
    fun autoCheckEnabled(): Boolean = prefs.get("update_auto_check") != "false"

    /** Checks the server and, when a newer version exists that the user was not yet told about, notifies. */
    suspend fun checkAndNotify(): UpdateCheckResult {
        val origin = environment.currentOrigin() ?: return UpdateCheckResult.Error("no server")
        val result = checker.check(origin, installedVersionCode())
        if (result is UpdateCheckResult.Available) {
            val last = prefs.get("update_notified_code")?.toLongOrNull() ?: 0L
            if (result.release.versionCode > last) {
                UpdateNotifier.show(app, result.release.versionName)
                prefs.put("update_notified_code", result.release.versionCode.toString())
            }
        }
        return result
    }

    companion object {
        @Volatile private var instance: UpdateServices? = null
        fun get(context: Context): UpdateServices =
            instance ?: synchronized(this) { instance ?: UpdateServices(context).also { instance = it } }
    }
}
