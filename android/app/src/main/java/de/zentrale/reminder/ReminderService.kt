package de.zentrale.reminder

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Dauerhaft laufender Dienst: prüft jede Minute auf fällige Erinnerungen.
 * Läuft weiter, wenn die App geschlossen wird. Android zeigt dafür eine ruhige Dauer-Meldung.
 */
class ReminderService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var job: Job? = null

    override fun onCreate() {
        super.onCreate()
        Notifications.ensureChannel(this)
        ensureServiceChannel()
        startForegroundCompat()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (Prefs.token(this).isEmpty()) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (job == null) {
            job = scope.launch {
                while (isActive) {
                    try {
                        ReminderCheck.run(this@ReminderService)
                    } catch (_: Exception) {
                        // Nächste Minute neuer Versuch.
                    }
                    delay(60_000L)
                }
            }
        }
        ReminderAlarm.schedule(this)
        return START_STICKY
    }

    override fun onDestroy() {
        job?.cancel()
        scope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun ensureServiceChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                SERVICE_CHANNEL,
                "Erinnerungen aktiv",
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "Zeigt, dass die App im Hintergrund nach Erinnerungen sucht"
                setShowBadge(false)
                setSound(null, null)
                enableVibration(false)
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun startForegroundCompat() {
        val pending = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, SERVICE_CHANNEL)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle("Erinnerungen sind aktiv")
            .setContentText("Die App prüft jede Minute auf neue Meldungen.")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(pending)
            .build()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(SERVICE_NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(SERVICE_NOTIFICATION, notification)
        }
    }

    companion object {
        const val SERVICE_CHANNEL = "erinnerungen-dienst"
        const val SERVICE_NOTIFICATION = 9001

        fun start(ctx: Context) {
            if (Prefs.token(ctx).isEmpty()) return
            try {
                startService(ctx, Intent(ctx, ReminderService::class.java))
            } catch (_: Exception) {
                // Android 12+ kann den Start aus dem Hintergrund ablehnen.
                // Der Weckalarm versucht es dann erneut.
            }
        }

        private fun startService(ctx: Context, intent: Intent) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent)
            } else {
                ctx.startService(intent)
            }
        }

        fun stop(ctx: Context) {
            try {
                ctx.stopService(Intent(ctx, ReminderService::class.java))
            } catch (_: Exception) {
                // Dienst läuft nicht.
            }
        }
    }
}
