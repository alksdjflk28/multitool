package de.zentrale.reminder

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class ReminderSettingsActivity : Activity() {
    private lateinit var serverField: EditText
    private lateinit var userField: EditText
    private lateinit var passField: EditText
    private lateinit var statusView: TextView
    private lateinit var loginButton: Button
    private lateinit var checkButton: Button
    private lateinit var logoutButton: Button
    private lateinit var batteryButton: Button
    private lateinit var notifyButton: Button
    private val scope = CoroutineScope(Dispatchers.Main)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Notifications.ensureChannel(this)
        askNotificationPermission()
        setContentView(buildUi())
        refreshStatus()
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
        if (Prefs.token(this).isNotEmpty()) {
            ReminderAlarm.schedule(this)
            ReminderWorker.schedule(this)
            ReminderWorker.runNow(this)
            ReminderService.start(this)
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun label(text: String): TextView = TextView(this).apply {
        this.text = text
        setTextColor(Color.parseColor("#8B93A7"))
        textSize = 12f
        setPadding(0, dp(14), 0, dp(4))
    }

    private fun field(hint: String, value: String, inputType: Int = InputType.TYPE_CLASS_TEXT): EditText =
        EditText(this).apply {
            this.hint = hint
            setText(value)
            this.inputType = inputType
            setTextColor(Color.parseColor("#E8EAF1"))
            setHintTextColor(Color.parseColor("#5A6274"))
            setBackgroundColor(Color.parseColor("#171B25"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            )
        }

    private fun button(text: String, primary: Boolean): Button = Button(this).apply {
        this.text = text
        textSize = 14f
        isAllCaps = false
        setTextColor(Color.parseColor(if (primary) "#0B0D12" else "#E8EAF1"))
        backgroundTintList = ColorStateList.valueOf(
            Color.parseColor(if (primary) "#7C9CFF" else "#232936"),
        )
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ).apply { topMargin = dp(10) }
    }

    private fun buildUi(): ScrollView {
        val scroll = ScrollView(this)
        scroll.setBackgroundColor(Color.parseColor("#0B0D12"))
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.START
            setPadding(dp(22), dp(30), dp(22), dp(30))
        }
        scroll.addView(
            root,
            ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT),
        )

        root.addView(TextView(this).apply {
            text = "Zentrale Erinnerungen"
            setTextColor(Color.parseColor("#E8EAF1"))
            textSize = 23f
        })
        root.addView(TextView(this).apply {
            text = "Meldungen für Termine, Aufgaben und Training. Die App prüft jede Minute, auch bei geschlossener App."
            setTextColor(Color.parseColor("#8B93A7"))
            textSize = 13f
            setPadding(0, dp(6), 0, dp(6))
        })

        root.addView(label("Server"))
        serverField = field("https://sport-multitool.vercel.app", Prefs.server(this), InputType.TYPE_TEXT_VARIATION_URI)
        root.addView(serverField)

        root.addView(label("Benutzername"))
        userField = field("Benutzername", Prefs.username(this))
        root.addView(userField)

        root.addView(label("Passwort"))
        passField = field(
            "Passwort",
            "",
            InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD,
        )
        root.addView(passField)

        loginButton = button("Anmelden und Erinnerungen aktivieren", true)
        loginButton.setOnClickListener { login() }
        root.addView(loginButton)

        checkButton = button("Jetzt prüfen (Test)", false)
        checkButton.setOnClickListener {
            ReminderWorker.runNow(this)
            ReminderAlarm.schedule(this)
            ReminderService.start(this)
            toast("Prüfung gestartet")
        }
        root.addView(checkButton)

        batteryButton = button("Hintergrund erlauben (Akku)", false)
        batteryButton.setOnClickListener { askBatteryExemption() }
        root.addView(batteryButton)

        notifyButton = button("Benachrichtigungen prüfen", false)
        notifyButton.setOnClickListener { openNotificationSettings() }
        root.addView(notifyButton)

        logoutButton = button("Abmelden", false)
        logoutButton.setOnClickListener { logout() }
        root.addView(logoutButton)

        statusView = TextView(this).apply {
            setTextColor(Color.parseColor("#8B93A7"))
            textSize = 13f
            setPadding(0, dp(22), 0, dp(6))
        }
        root.addView(statusView)

        root.addView(TextView(this).apply {
            text = "Die App prüft automatisch jede Minute, auch im Hintergrund. Der Knopf „Jetzt prüfen“ ist nur zum Testen. Damit Android nicht dazwischenfunkt, „Hintergrund erlauben (Akku)“ antippen."
            setTextColor(Color.parseColor("#5A6274"))
            textSize = 12f
            setPadding(0, dp(10), 0, 0)
        })

        return scroll
    }

    private fun askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }

    private fun refreshStatus() {
        val token = Prefs.token(this)
        if (token.isEmpty()) {
            statusView.text = "Nicht angemeldet. Erinnerungen sind aus."
            checkButton.isEnabled = false
            logoutButton.isEnabled = false
            return
        }
        val last = Prefs.lastCheck(this)
        val whenText = if (last > 0) {
            SimpleDateFormat("dd.MM.yyyy, HH:mm", Locale.GERMANY).format(Date(last))
        } else {
            "noch nicht"
        }
        val user = Prefs.username(this).ifEmpty { "deinem Konto" }
        val result = Prefs.status(this).ifEmpty { "noch kein Ergebnis" }
        val notifications = if (NotificationManagerCompat.from(this).areNotificationsEnabled()) {
            "erlaubt"
        } else {
            "blockiert"
        }
        statusView.text = "Angemeldet als $user.\n" +
            "Automatische Prüfung: jede Minute.\n" +
            "Letzte Prüfung: $whenText.\n" +
            "Ergebnis: $result\n" +
            "Benachrichtigungen: $notifications\n" +
            "Server: ${Prefs.server(this)}"
        checkButton.isEnabled = true
        logoutButton.isEnabled = true
        batteryButton.isEnabled = !isBatteryExempt()
        notifyButton.isEnabled = notifications != "erlaubt"
    }

    private fun isBatteryExempt(): Boolean {
        val pm = getSystemService(PowerManager::class.java) ?: return false
        return pm.isIgnoringBatteryOptimizations(packageName)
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

    private fun askBatteryExemption() {
        if (isBatteryExempt()) {
            toast("Akku-Optimierung ist schon aus.")
            return
        }
        try {
            startActivity(
                Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:$packageName"),
                ),
            )
        } catch (_: Exception) {
            startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
    }

    private fun login() {
        val server = serverField.text.toString().trim().trimEnd('/')
        val user = userField.text.toString().trim()
        val pass = passField.text.toString()
        if (server.isEmpty() || user.isEmpty() || pass.isEmpty()) {
            toast("Bitte Server, Benutzer und Passwort eingeben.")
            return
        }
        loginButton.isEnabled = false
        statusView.text = "Anmeldung läuft …"

        scope.launch {
            val result = withContext(Dispatchers.IO) {
                try {
                    val body = JSONObject()
                        .put("username", user)
                        .put("password", pass)
                        .toString()
                    Api.request(server, "/login", "POST", null, body)
                } catch (_: Exception) {
                    null
                }
            }
            loginButton.isEnabled = true
            if (result == null) {
                statusView.text = "Server nicht erreichbar. Bitte Adresse und Internet prüfen."
                return@launch
            }
            val (code, text) = result
            if (code == 200) {
                val token = try {
                    JSONObject(text).optString("token", "")
                } catch (_: Exception) {
                    ""
                }
                if (token.isEmpty()) {
                    statusView.text = "Antwort ohne Anmelde-Token."
                    return@launch
                }
                Prefs.save(this@ReminderSettingsActivity, server, user, token)
                passField.setText("")
                refreshStatus()
                ReminderWorker.schedule(this@ReminderSettingsActivity)
                ReminderAlarm.schedule(this@ReminderSettingsActivity)
                ReminderWorker.runNow(this@ReminderSettingsActivity)
                ReminderService.start(this@ReminderSettingsActivity)
                toast("Erinnerungen sind aktiv")
            } else {
                val message = try {
                    JSONObject(text).optString("error", "")
                } catch (_: Exception) {
                    ""
                }
                statusView.text = if (message.isNotEmpty()) {
                    "Anmeldung fehlgeschlagen: $message"
                } else {
                    "Anmeldung fehlgeschlagen (Code $code)."
                }
            }
        }
    }

    private fun logout() {
        Prefs.clear(this)
        ReminderWorker.cancel(this)
        ReminderAlarm.cancel(this)
        ReminderService.stop(this)
        refreshStatus()
        toast("Abgemeldet. Erinnerungen sind aus.")
    }

    private fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }
}
