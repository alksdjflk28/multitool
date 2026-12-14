package de.zentrale.reminder

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.WindowInsets
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.ContextCompat

class MainActivity : Activity() {
    private lateinit var web: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Notifications.ensureChannel(this)
        askNotificationPermission()

        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#0B0D12"))
        setContentView(web)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            loadWithOverviewMode = true
            useWideViewPort = true
            builtInZoomControls = false
        }

        applyWindowInsets()

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                return handleUrl(request.url)
            }

            @Deprecated("Deprecated in Java")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
                return handleUrl(Uri.parse(url))
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                view.postDelayed({ syncLogin() }, 1200)
            }
        }

        // Ohne WebChromeClient zeigt Android keine confirm()-Dialoge an.
        // Dann würde z. B. "Eintrag löschen?" stillschweigend abgebrochen.
        web.webChromeClient = object : WebChromeClient() {
            override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                val r = result ?: return false
                AlertDialog.Builder(this@MainActivity)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok) { _, _ -> r.confirm() }
                    .setOnCancelListener { r.cancel() }
                    .show()
                return true
            }

            override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                val r = result ?: return false
                AlertDialog.Builder(this@MainActivity)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok) { _, _ -> r.confirm() }
                    .setNegativeButton(android.R.string.cancel) { _, _ -> r.cancel() }
                    .setOnCancelListener { r.cancel() }
                    .show()
                return true
            }
        }

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState)
        } else {
            web.loadUrl(Prefs.server(this))
        }
    }

    override fun onResume() {
        super.onResume()
        if (this::web.isInitialized) web.postDelayed({ syncLogin() }, 600)
        if (Prefs.token(this).isNotEmpty()) {
            ReminderAlarm.schedule(this)
            ReminderWorker.schedule(this)
            ReminderWorker.runNow(this)
            ensureBackgroundAllowed()
        }
    }

    /** Dienst starten und einmalig den Akku-Dialog zeigen, damit die Minutenprüfung durchläuft. */
    private fun ensureBackgroundAllowed() {
        ReminderService.start(this)
        val pm = getSystemService(PowerManager::class.java) ?: return
        if (pm.isIgnoringBatteryOptimizations(packageName)) return
        if (Prefs.flag(this, "battery_asked")) return
        Prefs.setFlag(this, "battery_asked", true)
        try {
            startActivity(
                Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:$packageName"),
                ),
            )
        } catch (_: Exception) {
            // Kein Dialog verfügbar: Knopf in den Einstellungen bleibt.
        }
    }

    /** Übernimmt den Login der Website, damit Erinnerungen ohne zweite Anmeldung laufen. */
    private fun syncLogin() {
        if (!this::web.isInitialized) return
        val script =
            "(function(){try{" +
                "var t=sessionStorage.getItem('zentrale_session_token')||'';" +
                "var el=document.querySelector('.sidebar-foot .user strong');" +
                "var u=el?el.textContent.trim():'';" +
                "var login=!!document.getElementById('login-form');" +
                "return 'T:'+encodeURIComponent(t)+'|U:'+encodeURIComponent(u)+'|'+(login?'L':'');" +
                "}catch(e){return 'T:'}})()"
        web.evaluateJavascript(script) { raw ->
            val text = (raw ?: "").trim().removeSurrounding("\"")
            if (!text.startsWith("T:")) return@evaluateJavascript
            val parts = text.split("|")
            val token = Uri.decode(parts.getOrNull(0)?.removePrefix("T:") ?: "")
            val user = Uri.decode(parts.getOrNull(1)?.removePrefix("U:") ?: "")
            val onLogin = parts.getOrNull(2) == "L"

            if (token.isNotEmpty()) {
                if (token != Prefs.token(this) || (user.isNotEmpty() && user != Prefs.username(this))) {
                    Prefs.save(this, Prefs.server(this), user, token)
                    ReminderAlarm.schedule(this)
                    ReminderWorker.schedule(this)
                    ensureBackgroundAllowed()
                }
                ReminderWorker.runNow(this)
                ReminderAlarm.schedule(this)
                ReminderService.start(this)
            }
        }
    }

    private fun handleUrl(url: Uri): Boolean {
        if (url.scheme == "zentrale") {
            when (url.host) {
                "reminders" -> startActivity(Intent(this, ReminderSettingsActivity::class.java))
                "reload" -> web.reload()
            }
            return true
        }
        val ownHost = Uri.parse(Prefs.server(this)).host
        if (url.host == ownHost) return false
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, url))
            true
        } catch (_: Exception) {
            true
        }
    }

    /** Ab Android 15 liegt der Inhalt hinter Status- und Navigationsleiste. */
    private fun applyWindowInsets() {
        if (Build.VERSION.SDK_INT >= 35) {
            web.setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (this::web.isInitialized && web.canGoBack()) {
            web.goBack()
        } else {
            super.onBackPressed()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onDestroy() {
        if (this::web.isInitialized) web.destroy()
        super.onDestroy()
    }

    /** Fragt beim Start automatisch nach der Erlaubnis für Meldungen. */
    private fun askNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        if (!Prefs.flag(this, "notif_asked")) {
            Prefs.setFlag(this, "notif_asked", true)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        } else if (shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        } else if (!Prefs.flag(this, "notif_settings_opened")) {
            Prefs.setFlag(this, "notif_settings_opened", true)
            openNotificationSettings()
        }
    }

    private fun openNotificationSettings() {
        try {
            startActivity(
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, packageName),
            )
        } catch (_: Exception) {
            startActivity(
                Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:$packageName"),
                ),
            )
        }
    }
}
