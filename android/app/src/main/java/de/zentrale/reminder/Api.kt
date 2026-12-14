package de.zentrale.reminder

import java.net.HttpURLConnection
import java.net.URL

object Api {
    /** Kleiner HTTP-Client ohne Zusatz-Bibliothek. Gibt Status und Antworttext zurück. */
    fun request(
        server: String,
        path: String,
        method: String = "GET",
        token: String? = null,
        body: String? = null,
    ): Pair<Int, String> {
        val url = URL(server.trimEnd('/') + "/api" + path)
        val conn = url.openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 15_000
        conn.readTimeout = 15_000
        conn.setRequestProperty("Accept", "application/json")
        if (!token.isNullOrEmpty()) {
            conn.setRequestProperty("Authorization", "Bearer $token")
        }
        if (body != null) {
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
        conn.disconnect()
        return code to text
    }
}
