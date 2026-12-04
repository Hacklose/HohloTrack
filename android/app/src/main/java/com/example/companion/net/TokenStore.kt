package com.example.companion.net

import android.content.Context

data class StoredToken(val deviceId: String, val deviceToken: String)

/** Persist the device token in SharedPreferences (no Room/DataStore). */
class TokenStore(context: Context) {
    private val prefs = context.applicationContext
        .getSharedPreferences("companion", Context.MODE_PRIVATE)

    fun save(deviceId: String, deviceToken: String) {
        prefs.edit()
            .putString("device_id", deviceId)
            .putString("device_token", deviceToken)
            .apply()
    }

    fun load(): StoredToken? {
        val id = prefs.getString("device_id", null) ?: return null
        val token = prefs.getString("device_token", null) ?: return null
        return StoredToken(id, token)
    }

    fun clear() {
        prefs.edit().clear().apply()
    }
}
