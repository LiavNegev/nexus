package io.github.liavnegev.nexus.notify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** Keeps the phone awake for [block] after onReceive has returned; Android allows about ten seconds. */
private fun BroadcastReceiver.runBriefly(block: suspend () -> Unit) {
    val pending = goAsync()
    CoroutineScope(Dispatchers.IO).launch {
        try { withTimeoutOrNull(9_000) { block() } } finally { pending.finish() }
    }
}

/** The alarm for the next reminder. Not exported: only our own alarm reaches it. */
class ReminderAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val engine = NoticeServices.get(context).engine
        runBriefly { engine.onAlarm() }
    }
}

/** A restart of the phone clears every alarm; so can an update of the app. Both are set again from what was saved. */
class RestoreAlarmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val engine = NoticeServices.get(context).engine
        runBriefly { engine.restore() }
    }
}
