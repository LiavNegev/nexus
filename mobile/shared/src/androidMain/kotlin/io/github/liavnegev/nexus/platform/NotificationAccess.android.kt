package io.github.liavnegev.nexus.platform

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect

private tailrec fun Context.activity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.activity()
    else -> null
}

@Composable
actual fun rememberNotificationAccess(onAllowed: () -> Unit): NotificationAccess {
    val context = LocalContext.current
    val turnedOn by rememberUpdatedState(onAllowed)
    // Android does not say "never ask again" is on. After it was asked once, "no explanation wanted" means just that.
    val memory = remember { PlainStore(context, "prefs") }
    fun allowedNow() = NotificationManagerCompat.from(context).areNotificationsEnabled()
    fun settingsOnlyNow(): Boolean {
        if (Build.VERSION.SDK_INT < 33) return true
        val activity = context.activity() ?: return true
        return memory.get(ASKED) != null && !ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.POST_NOTIFICATIONS)
    }
    var allowed by remember { mutableStateOf(allowedNow()) }
    var onlyInSettings by remember { mutableStateOf(settingsOnlyNow()) }
    fun look() {
        val before = allowed
        allowed = allowedNow()
        onlyInSettings = settingsOnlyNow()
        if (allowed && !before) turnedOn()
    }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        memory.put(ASKED, "true")
        look()
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { look() }
    return remember {
        object : NotificationAccess {
            override val allowed get() = allowed
            override val onlyInSettings get() = onlyInSettings
            override fun request() {
                if (allowed) return
                if (!onlyInSettings) ask.launch(Manifest.permission.POST_NOTIFICATIONS)
                else context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
            }
        }
    }
}

private const val ASKED = "notification_permission_asked"
