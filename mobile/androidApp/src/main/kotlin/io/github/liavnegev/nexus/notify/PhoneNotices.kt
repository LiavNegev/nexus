package io.github.liavnegev.nexus.notify

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import io.github.liavnegev.nexus.BackgroundNotices
import io.github.liavnegev.nexus.MainActivity
import io.github.liavnegev.nexus.NexusApplication
import io.github.liavnegev.nexus.R
import io.github.liavnegev.nexus.platform.PlainStore
import io.github.liavnegev.nexus.platform.applyUiLanguage
import io.github.liavnegev.nexus.update.UpdateServices
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlin.time.Instant

/**
 * [NoticePlatform] for Android (ADR-029): the notification shade and the alarm clock.
 *
 * The alarms are the inexact kind, which needs no permission. Two are set for the same moment and
 * whichever rings first cancels the other: `setWindow` is at most ten minutes late but waits while
 * the phone sleeps deeply (Doze), `setAndAllowWhileIdle` also rings then. [nextWake] does the rest.
 */
class PhoneNotices(context: Context) : NoticePlatform {
    private val app = context.applicationContext
    private val manager = app.getSystemService(NotificationManager::class.java)
    private val alarms = app.getSystemService(AlarmManager::class.java)
    private val controller get() = (app as NexusApplication).controller

    override fun mayShow(): Boolean = NotificationManagerCompat.from(app).areNotificationsEnabled()

    override suspend fun show(notice: Notice) {
        // The app's own language, which can differ from the phone's; no screen has set it when the app was closed.
        applyUiLanguage(controller.effectiveLanguage)
        val channel = NoticeChannel.of(notice.kind)
        ensureChannel(channel)
        val (title, text) = shadeStrings(notice, controller.displayPrefs, Instant.fromEpochMilliseconds(System.currentTimeMillis()))
        // Only the page to open travels in the intent. The action makes each notification's intent its own.
        val open = Intent(app, MainActivity::class.java).setAction("$ACTION_OPEN:${notice.tag}")
            .putExtra(EXTRA_OPEN, true).putExtra(EXTRA_PATH, notice.link)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val tap = PendingIntent.getActivity(app, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val reminder = channel == NoticeChannel.REMINDERS
        val built = NotificationCompat.Builder(app, channel.id)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setWhen(notice.atMs).setShowWhen(true)
            .setCategory(if (reminder) NotificationCompat.CATEGORY_REMINDER else NotificationCompat.CATEGORY_STATUS)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build()
        manager.notify(notice.tag, NOTIFICATION_ID, built)
    }

    override fun dismiss(tag: String) = manager.cancel(tag, NOTIFICATION_ID)

    override fun dismissAll() = manager.activeNotifications.filter { it.id == NOTIFICATION_ID }.forEach { manager.cancel(it.tag, it.id) }

    override fun setWake(atMs: Long?) {
        val whileIdle = ring(REQUEST_IDLE)
        val window = ring(REQUEST_WINDOW)
        alarms.cancel(whileIdle)
        alarms.cancel(window)
        if (atMs == null) return
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, whileIdle)
        alarms.setWindow(AlarmManager.RTC_WAKEUP, atMs, WINDOW_MS, window)
    }

    /** A "working set" app gets ten wake-ups an hour, a less used one two or one (Android 9+). */
    override fun mayStep(): Boolean = Build.VERSION.SDK_INT < 28 ||
        app.getSystemService(UsageStatsManager::class.java).appStandbyBucket <= UsageStatsManager.STANDBY_BUCKET_WORKING_SET

    private fun ring(request: Int): PendingIntent =
        PendingIntent.getBroadcast(app, request, Intent(app, ReminderAlarmReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    /** Also renames the channel after a change of language. */
    private suspend fun ensureChannel(channel: NoticeChannel) {
        // A reminder is about now, so it pops up; the rest waits in the shade.
        val importance = if (channel == NoticeChannel.REMINDERS) NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_DEFAULT
        manager.createNotificationChannel(NotificationChannel(channel.id, channel.name(), importance).apply { description = channel.about() })
    }

    companion object {
        const val EXTRA_OPEN = "open_notice"
        const val EXTRA_PATH = "open_path"
        private const val ACTION_OPEN = "io.github.liavnegev.nexus.OPEN"
        /** Every notification has the same id and its own tag. */
        private const val NOTIFICATION_ID = 4301
        private const val REQUEST_IDLE = 4302
        private const val REQUEST_WINDOW = 4303
        /** The shortest window Android accepts. */
        private const val WINDOW_MS = 10 * 60_000L
    }
}

/** The one [NoticeEngine] of the process, and the app's way to it. */
class NoticeServices private constructor(context: Context) : BackgroundNotices {
    private val app = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val updates = UpdateServices.get(app)
    val engine = NoticeEngine(
        store = PlainStore(app, "notices"),
        fetch = NoticeClient(updates.http, updates.environment)::fetch,
        token = updates.environment::token,
        platform = PhoneNotices(app),
        now = System::currentTimeMillis,
    )

    override fun sync() {
        NoticeWorker.schedulePeriodic(app)
        scope.launch { engine.sync() }
    }

    override fun clear() {
        NoticeWorker.cancel(app)
        scope.launch { engine.clear() }
    }

    override fun onList(list: List<ServerNotice>) { scope.launch { engine.onList(list) } }

    companion object {
        @Volatile private var instance: NoticeServices? = null
        fun get(context: Context): NoticeServices =
            instance ?: synchronized(this) { instance ?: NoticeServices(context).also { instance = it } }
    }
}
