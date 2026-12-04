package com.example.companion.net

import android.content.Context

data class StoredToken(val deviceId: String, val deviceToken: String, val serverUrl: String? = null)

/** Pure persistence seam: encode a token (with optional server URL) to flat string pairs. */
fun storedTokenToValues(token: StoredToken): Map<String, String> = mapOf(
    "device_id" to token.deviceId,
    "device_token" to token.deviceToken,
    "server_url" to (token.serverUrl ?: ""),
)

/** Pure persistence seam: decode flat string pairs (as read from SharedPreferences) into a token. */
fun storedTokenFromValues(values: Map<String, String?>): StoredToken? {
    val id = values["device_id"]?.takeIf { it.isNotEmpty() } ?: return null
    val token = values["device_token"]?.takeIf { it.isNotEmpty() } ?: return null
    val url = values["server_url"]?.takeIf { it.isNotEmpty() }
    return StoredToken(id, token, url)
}

/** Persist the device token (and server URL) in SharedPreferences (no Room/DataStore). */
class TokenStore(context: Context) {
    private val prefs = context.applicationContext
        .getSharedPreferences("companion", Context.MODE_PRIVATE)

    fun save(deviceId: String, deviceToken: String) {
        save(deviceId, deviceToken, loadServerUrl())
    }

    fun save(deviceId: String, deviceToken: String, serverUrl: String?) {
        val edit = prefs.edit()
        storedTokenToValues(StoredToken(deviceId, deviceToken, serverUrl)).forEach { (k, v) ->
            edit.putString(k, v)
        }
        edit.apply()
    }

    /** Persist only the server URL (so a URL typed before pairing survives restarts). */
    fun saveServerUrl(url: String) {
        prefs.edit().putString("server_url", url).apply()
    }

    fun loadServerUrl(): String? =
        prefs.getString("server_url", null)?.takeIf { it.isNotEmpty() }

    fun load(): StoredToken? = storedTokenFromValues(
        mapOf(
            "device_id" to prefs.getString("device_id", null),
            "device_token" to prefs.getString("device_token", null),
            "server_url" to prefs.getString("server_url", null),
        )
    )

    fun clear() {
        prefs.edit().clear().apply()
    }
}
