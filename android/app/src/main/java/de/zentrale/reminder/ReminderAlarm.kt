package de.zentrale.reminder

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * Weckt die App alle 10 Minuten und prüft direkt, ohne WorkManager.
 * Läuft auch, wenn die App geschlossen ist.
 */
class ReminderAlarm : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        // Dienst wieder anwerfen, falls Android ihn beendet hat.
        ReminderService.start(app)
        val pending = goAsync()
        Thread {
            try {
                ReminderCheck.run(app)
            } catch (_: Exception) {
                // Nichts weiter: der nächste Lauf versucht es erneut.
            } finally {
                try {
                    pending.finish()
                } catch (_: Exception) {
                    // Schon beendet.
                }
                schedule(app)
            }
        }.start()
    }

    companion object {
        private const val INTERVAL_MS = 10 * 60 * 1000L
        private const val REQUEST = 4711

        fun schedule(ctx: Context) {
            if (Prefs.token(ctx).isEmpty()) return
            val alarm = ctx.getSystemService(AlarmManager::class.java) ?: return
            val pending = PendingIntent.getBroadcast(
                ctx,
                REQUEST,
                Intent(ctx, ReminderAlarm::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val at = System.currentTimeMillis() + INTERVAL_MS
            val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarm.canScheduleExactAlarms()
            try {
                if (exact) {
                    alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
                } else {
                    alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
                }
            } catch (_: SecurityException) {
                alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            }
        }

        fun cancel(ctx: Context) {
            val alarm = ctx.getSystemService(AlarmManager::class.java) ?: return
            val pending = PendingIntent.getBroadcast(
                ctx,
                REQUEST,
                Intent(ctx, ReminderAlarm::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            alarm.cancel(pending)
        }
    }
}
