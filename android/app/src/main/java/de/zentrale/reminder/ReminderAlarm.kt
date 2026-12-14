package de.zentrale.reminder

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

/** Weckt die App alle 15 Minuten, auch wenn sie im Hintergrund liegt. */
class ReminderAlarm : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (Prefs.token(context).isNotEmpty()) {
            ReminderWorker.runNow(context)
        }
        schedule(context)
    }

    companion object {
        private const val INTERVAL_MS = 15 * 60 * 1000L
        private const val REQUEST = 4711

        fun schedule(ctx: Context) {
            val alarm = ctx.getSystemService(AlarmManager::class.java) ?: return
            val intent = Intent(ctx, ReminderAlarm::class.java)
            val pending = PendingIntent.getBroadcast(
                ctx,
                REQUEST,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val at = System.currentTimeMillis() + INTERVAL_MS
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            } else {
                alarm.set(AlarmManager.RTC_WAKEUP, at, pending)
            }
        }

        fun cancel(ctx: Context) {
            val alarm = ctx.getSystemService(AlarmManager::class.java) ?: return
            val intent = Intent(ctx, ReminderAlarm::class.java)
            val pending = PendingIntent.getBroadcast(
                ctx,
                REQUEST,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            alarm.cancel(pending)
        }
    }
}
