package com.example.companion.net

import com.example.companion.DeviceSnapshot
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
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

open class SnapshotSender(
    private val baseUrl: String,
    private val client: OkHttpClient = OkHttpClient(),
    private val dispatcher: CoroutineDispatcher = Dispatchers.IO,
) {
    /** POST one snapshot. Returns true on a 2xx response. */
    open fun post(token: String, snapshot: DeviceSnapshot): Boolean {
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

    /**
     * Post periodically on [scope]; stops when the scope is cancelled. The blocking [post] runs
     * on [dispatcher] (IO by default), never on the caller's dispatcher. Each POST outcome is
     * reported through [onResult]. Returns the running [Job] so callers can cancel/guard it.
     */
    fun startPeriodic(
        scope: CoroutineScope,
        token: String,
        snapshot: () -> DeviceSnapshot,
        intervalMs: Long = 30_000L,
        onResult: (Boolean) -> Unit = {},
    ): Job = scope.launch {
        while (isActive) {
            val succeeded = withContext(dispatcher) { post(token, snapshot()) }
            onResult(succeeded)
            delay(intervalMs)
        }
    }
}
