package io.github.liavnegev.nexus.notify

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** Asks the server for new notifications and the coming reminders while the app is closed. Short and plain work: never expedited or foreground (see the manifest). */
class NoticeWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = when {
        NoticeServices.get(applicationContext).engine.sync() -> Result.success()
        // The next periodic run is near anyway; only a push has nothing after it.
        tags.contains(ONCE) && runAttemptCount < 3 -> Result.retry()
        else -> Result.success()
    }

    companion object {
        private const val PERIODIC = "nexus-notices"
        private const val ONCE = "nexus-notices-now"
        private val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        /** Every 15 minutes, the shortest Android allows, while there is a network. */
        fun schedulePeriodic(context: Context) {
            val request = PeriodicWorkRequestBuilder<NoticeWorker>(15, TimeUnit.MINUTES).setConstraints(connected).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, request)
        }

        /** One check now (a push message, a restart of the phone). */
        fun checkNow(context: Context) {
            val request = OneTimeWorkRequestBuilder<NoticeWorker>().setConstraints(connected).addTag(ONCE).build()
            WorkManager.getInstance(context).enqueueUniqueWork(ONCE, ExistingWorkPolicy.REPLACE, request)
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).run { cancelUniqueWork(PERIODIC); cancelUniqueWork(ONCE) }
        }
    }
}
