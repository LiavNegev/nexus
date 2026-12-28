package io.github.liavnegev.nexus.update

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import io.github.liavnegev.nexus.notify.NoticeWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/** Receives FCM: a new token is registered with the server, an `app_update` or `notification` message triggers a check. */
class NexusMessagingService : FirebaseMessagingService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNewToken(token: String) {
        val services = UpdateServices.get(this)
        scope.launch { services.registrar.register(token, services.installedVersionCode()) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        if (message.data["type"] == "app_update" && UpdateServices.get(this).autoCheckEnabled()) {
            UpdateWorker.checkNow(applicationContext)
        }
        // The message says only that there is something new; what it is comes from the server, over our own connection.
        if (message.data["type"] == "notification") NoticeWorker.checkNow(applicationContext)
    }
}

/** Registers the current FCM token with the server (only when signed in and Firebase is configured). */
object PushRegistration {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Call on app start and after sign-in. Safe without google-services.json: it does nothing then. */
    fun sync(context: Context) {
        val app = context.applicationContext
        if (FirebaseApp.getApps(app).isEmpty()) return
        val services = UpdateServices.get(app)
        FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
            scope.launch { services.registrar.register(token, services.installedVersionCode()) }
        }
    }
}
