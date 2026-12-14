package de.zentrale.reminder

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class ReminderWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val ctx = applicationContext
        val token = Prefs.token(ctx)
        if (token.isEmpty()) return Result.success()

        val response = try {
            Api.request(Prefs.server(ctx), "/reminders/due", token = token)
        } catch (_: Exception) {
            return Result.retry()
        }
        if (response.first == 401 || response.first == 403) return Result.success()
        if (response.first != 200) return Result.retry()

        val items = try {
            JSONObject(response.second).optJSONArray("items")
        } catch (_: Exception) {
            null
        } ?: return Result.success()

        Notifications.ensureChannel(ctx)
        for (i in 0 until items.length()) {
            val item = items.getJSONObject(i)
            Notifications.show(
                ctx,
                item.optString("kind", "item"),
                item.optInt("id", i),
                item.optString("title", "Erinnerung"),
                item.optString("body", ""),
            )
        }
        Prefs.setLastCheck(ctx, System.currentTimeMillis())
        return Result.success()
    }

    companion object {
        private const val NAME = "zentrale-reminders"

        private fun constraints() = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        fun schedule(ctx: Context) {
            val request = PeriodicWorkRequestBuilder<ReminderWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints())
                .build()
            WorkManager.getInstance(ctx)
                .enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.UPDATE, request)
        }

        fun runNow(ctx: Context) {
            val request = OneTimeWorkRequestBuilder<ReminderWorker>()
                .setConstraints(constraints())
                .build()
            WorkManager.getInstance(ctx).enqueue(request)
        }

        fun cancel(ctx: Context) {
            WorkManager.getInstance(ctx).cancelUniqueWork(NAME)
        }
    }
}
