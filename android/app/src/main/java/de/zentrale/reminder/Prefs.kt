package de.zentrale.reminder

import android.content.Context

object Prefs {
    private const val FILE = "zentrale"
    const val DEFAULT_SERVER = "https://sport-multitool.vercel.app"

    private fun sp(ctx: Context) = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun server(ctx: Context): String = sp(ctx).getString("server", DEFAULT_SERVER) ?: DEFAULT_SERVER
    fun token(ctx: Context): String = sp(ctx).getString("token", "") ?: ""
    fun username(ctx: Context): String = sp(ctx).getString("user", "") ?: ""
    fun lastCheck(ctx: Context): Long = sp(ctx).getLong("last_check", 0L)

    fun save(ctx: Context, server: String, user: String, token: String) {
        sp(ctx).edit()
            .putString("server", server)
            .putString("user", user)
            .putString("token", token)
            .apply()
    }

    fun setLastCheck(ctx: Context, value: Long) {
        sp(ctx).edit().putLong("last_check", value).apply()
    }

    fun status(ctx: Context): String = sp(ctx).getString("status", "") ?: ""

    fun setStatus(ctx: Context, value: String) {
        sp(ctx).edit().putString("status", value).apply()
    }

    fun flag(ctx: Context, name: String): Boolean = sp(ctx).getBoolean(name, false)

    fun setFlag(ctx: Context, name: String, value: Boolean) {
        sp(ctx).edit().putBoolean(name, value).apply()
    }

    fun clear(ctx: Context) {
        sp(ctx).edit().remove("token").apply()
    }
}
