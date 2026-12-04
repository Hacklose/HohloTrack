package com.example.companion.net

import com.example.companion.DeviceSnapshot
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

private val JSON = "application/json".toMediaType()

/** Body to POST, or null when battery_percent is unknown (the server requires it, so we skip). */
fun snapshotBodyOrNull(snapshot: DeviceSnapshot): String? {
    val battery = snapshot.battery_percent ?: return null
    return snapshotBody(battery, snapshot.charging, snapshot.network)
}

class SnapshotSender(
    private val baseUrl: String,
    private val client: OkHttpClient = OkHttpClient(),
) {
    /** POST one snapshot. Returns true on a 2xx response. */
    fun post(token: String, snapshot: DeviceSnapshot): Boolean {
        val body = snapshotBodyOrNull(snapshot) ?: return false
        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/v1/devices/me/snapshot")
            .header("Authorization", "Bearer $token")
            .post(body.toRequestBody(JSON))
            .build()
        return try {
            client.newCall(request).execute().use { it.isSuccessful }
        } catch (_: Exception) {
            false
        }
    }

    /** Post periodically on [scope]; stops when the scope is cancelled. */
    fun startPeriodic(
        scope: CoroutineScope,
        token: String,
        snapshot: () -> DeviceSnapshot,
        intervalMs: Long = 30_000L,
    ) {
        scope.launch {
            while (isActive) {
                post(token, snapshot())
                delay(intervalMs)
            }
        }
    }
}
