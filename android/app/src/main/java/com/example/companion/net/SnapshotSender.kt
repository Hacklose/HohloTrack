package com.example.companion.net

import com.example.companion.DeviceSnapshot
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineExceptionHandler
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
import java.io.IOException
import kotlin.coroutines.EmptyCoroutineContext

private val JSON = "application/json".toMediaType()

/** Body to POST, or null when battery_percent is unknown (the server requires it, so we skip). */
fun snapshotBodyOrNull(snapshot: DeviceSnapshot): String? {
    val battery = snapshot.battery_percent ?: return null
    return snapshotBody(battery, snapshot.charging, snapshot.network, snapshot.screen_w, snapshot.screen_h)
}

open class SnapshotSender(
    private val baseUrl: String,
    private val client: OkHttpClient = OkHttpClient(),
    private val dispatcher: CoroutineDispatcher = Dispatchers.IO,
) {
    /** POST one snapshot. Success on a 2xx response; failures are classified into [ApiResult]. */
    open fun post(token: String, snapshot: DeviceSnapshot): ApiResult<Unit> {
        val body = snapshotBodyOrNull(snapshot) ?: return ApiResult.NetworkError
        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/v1/devices/me/snapshot")
            .header("Authorization", "Bearer $token")
            .post(body.toRequestBody(JSON))
            .build()
        return try {
            client.newCall(request).execute().use { response ->
                if (response.isSuccessful) ApiResult.Success(Unit) else classifyFailure(response.code)
            }
        } catch (_: IOException) {
            ApiResult.NetworkError
        } catch (_: IllegalArgumentException) {
            ApiResult.NetworkError
        } catch (_: Exception) {
            ApiResult.NetworkError
        }
    }

    /**
     * Post periodically on [scope]; stops when the scope is cancelled, or immediately on an
     * [ApiResult.AuthError] (a bad/revoked token must not be retried forever). The blocking [post]
     * runs on [dispatcher] (IO by default), never on the caller's dispatcher. Each POST outcome is
     * reported through [onResult]. Returns the running [Job] so callers can cancel/guard it.
     */
    fun startPeriodic(
        scope: CoroutineScope,
        token: String,
        snapshot: () -> DeviceSnapshot,
        intervalMs: Long = 30_000L,
        onResult: (ApiResult<Unit>) -> Unit = {},
        handler: CoroutineExceptionHandler? = null,
    ): Job = scope.launch(handler ?: EmptyCoroutineContext) {
        while (isActive) {
            val result = withContext(dispatcher) { post(token, snapshot()) }
            onResult(result)
            if (result is ApiResult.AuthError) break
            delay(intervalMs)
        }
    }
}
