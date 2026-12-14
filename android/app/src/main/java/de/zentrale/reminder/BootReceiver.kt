package de.zentrale.reminder

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Nach einem Neustart des Handys die Prüfung wieder anwerfen. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (Prefs.token(context).isNotEmpty()) {
            ReminderAlarm.schedule(context)
            ReminderWorker.schedule(context)
            ReminderService.start(context)
        }
    }
}
