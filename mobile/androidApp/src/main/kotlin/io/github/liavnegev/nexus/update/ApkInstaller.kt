package io.github.liavnegev.nexus.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.provider.Settings
import android.widget.Toast
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Installs a verified APK through a PackageInstaller session. */
object ApkInstaller {
    const val ACTION_STATUS = "io.github.liavnegev.nexus.INSTALL_STATUS"

    /** Null when the session was committed; otherwise why not. The system may still ask the user to confirm. */
    suspend fun install(context: Context, path: String): UpdateError? = withContext(Dispatchers.IO) {
        val app = context.applicationContext
        val pm = app.packageManager
        if (!pm.canRequestPackageInstalls()) {
            // Send the user to "Install unknown apps" for this app; they come back and tap install again.
            app.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${app.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            return@withContext UpdateError.Permission
        }
        val file = File(path)
        if (!file.isFile) return@withContext UpdateError.Install
        val installer = pm.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setSize(file.length())
        try {
            val id = installer.createSession(params)
            installer.openSession(id).use { session ->
                file.inputStream().use { input ->
                    session.openWrite("nexus.apk", 0, file.length()).use { out ->
                        input.copyTo(out)
                        session.fsync(out)
                    }
                }
                val intent = Intent(app, InstallStatusReceiver::class.java).setAction(ACTION_STATUS)
                // Mutable: the system adds the status extras to this intent.
                val pending = PendingIntent.getBroadcast(app, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
                session.commit(pending.intentSender)
            }
            null
        } catch (e: Exception) {
            UpdateError.Install
        }
    }
}

/** Receives the installer's status: asks the user to confirm when needed, cleans up, reports failures. Not exported. */
class InstallStatusReceiver : BroadcastReceiver() {
    @Suppress("DEPRECATION")
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            PackageInstaller.STATUS_SUCCESS -> File(context.cacheDir, "updates").listFiles()?.forEach { it.delete() }
            PackageInstaller.STATUS_FAILURE_ABORTED -> Unit // user cancelled the dialog
            else -> {
                val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "install failed"
                Toast.makeText(context, message, Toast.LENGTH_LONG).show()
            }
        }
    }
}
