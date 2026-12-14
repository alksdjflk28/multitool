package de.zentrale.reminder

import android.content.Context
import org.json.JSONObject

/** Holt fällige Erinnerungen und zeigt sie als Meldung. Wird aus Worker und Weckalarm benutzt. */
object ReminderCheck {
    fun run(ctx: Context): Boolean {
        val token = Prefs.token(ctx)
        if (token.isEmpty()) {
            Prefs.setStatus(ctx, "Nicht angemeldet")
            return false
        }

        val response = try {
            Api.request(Prefs.server(ctx), "/reminders/due", token = token)
        } catch (_: Exception) {
            Prefs.setStatus(ctx, "Kein Netz")
            return false
        }

        Prefs.setLastCheck(ctx, System.currentTimeMillis())

        if (response.first == 401 || response.first == 403) {
            Prefs.setStatus(ctx, "Anmeldung abgelaufen. App öffnen und neu anmelden.")
            return false
        }
        if (response.first != 200) {
            Prefs.setStatus(ctx, "Server-Fehler ${response.first}")
            return false
        }

        val items = try {
            JSONObject(response.second).optJSONArray("items")
        } catch (_: Exception) {
            null
        } ?: return false

        Notifications.ensureChannel(ctx)
        var count = 0
        for (i in 0 until items.length()) {
            val item = items.optJSONObject(i) ?: continue
            Notifications.show(
                ctx,
                item.optString("kind", "item"),
                item.optInt("id", i),
                item.optString("title", "Erinnerung"),
                item.optString("body", ""),
            )
            count++
        }
        Prefs.setStatus(ctx, if (count == 0) "OK, nichts fällig" else "OK, $count Meldung(en)")
        return true
    }
}
