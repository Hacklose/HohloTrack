package com.example.companion.net

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

data class Claim(val deviceId: String, val deviceToken: String)

/** Parse a `/api/v1/pair/claim` response body; null when malformed or incomplete. */
fun parseClaim(json: String): Claim? {
    return try {
        val obj = JSONObject(json)
        val deviceId = obj.optString("device_id", "")
        val deviceToken = obj.optString("device_token", "")
        if (deviceId.isEmpty() || deviceToken.isEmpty()) null else Claim(deviceId, deviceToken)
    } catch (_: Exception) {
        null
    }
}

/** Parse a support-session response body for its "id"; null when missing. */
fun parseSessionId(json: String): String? {
    return try {
        JSONObject(json).optString("id", "").takeIf { it.isNotEmpty() }
    } catch (_: Exception) {
        null
    }
}

class ApiClient(private val client: OkHttpClient = OkHttpClient()) {
    /** Exchange a pairing code for a device token (POST `/api/v1/pair/claim`). */
    fun claim(baseUrl: String, code: String): ApiResult<Claim> = safeCall {
        val body = JSONObject().put("code", code).toString()
        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/v1/pair/claim")
            .post(body.toRequestBody("application/json".toMediaType()))
            .build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return@safeCall classifyFailure(response.code)
            val parsed = response.body?.string()?.let(::parseClaim)
            if (parsed == null) ApiResult.NetworkError else ApiResult.Success(parsed)
        }
    }

    /** Create a support session and return its id (POST `/api/v1/devices/me/support-sessions`). */
    fun createSession(baseUrl: String, token: String, mode: String): ApiResult<String> = safeCall {
        val body = JSONObject().put("mode", mode).toString()
        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/v1/devices/me/support-sessions")
            .header("Authorization", "Bearer $token")
            .post(body.toRequestBody("application/json".toMediaType()))
            .build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return@safeCall classifyFailure(response.code)
            val parsed = response.body?.string()?.let(::parseSessionId)
            if (parsed == null) ApiResult.NetworkError else ApiResult.Success(parsed)
        }
    }

    /** End a support session (POST `/api/v1/support-sessions/{id}/end`). */
    fun endSession(baseUrl: String, token: String, sessionId: String, reason: String): ApiResult<Unit> =
        safeCall {
            val body = JSONObject().put("reason", reason).toString()
            val request = Request.Builder()
                .url("${baseUrl.trimEnd('/')}/api/v1/support-sessions/$sessionId/end")
                .header("Authorization", "Bearer $token")
                .post(body.toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(request).execute().use { response ->
                if (response.isSuccessful) ApiResult.Success(Unit) else classifyFailure(response.code)
            }
        }

    /** Advance a session to `awaiting_consent` (POST `/api/v1/support-sessions/{id}/confirm`). */
    fun confirm(baseUrl: String, token: String, sessionId: String): ApiResult<Unit> =
        postLifecycle(baseUrl, token, sessionId, "confirm")

    /** Advance a session to `connecting` (POST `/api/v1/support-sessions/{id}/connect`). */
    fun connect(baseUrl: String, token: String, sessionId: String): ApiResult<Unit> =
        postLifecycle(baseUrl, token, sessionId, "connect")

    /** Advance a session to `active` (POST `/api/v1/support-sessions/{id}/activate`). */
    fun activate(baseUrl: String, token: String, sessionId: String): ApiResult<Unit> =
        postLifecycle(baseUrl, token, sessionId, "activate")

    /** POST a body-less session lifecycle step; Success on a 2xx response. */
    private fun postLifecycle(baseUrl: String, token: String, sessionId: String, action: String): ApiResult<Unit> =
        safeCall {
            val request = Request.Builder()
                .url("${baseUrl.trimEnd('/')}/api/v1/support-sessions/$sessionId/$action")
                .header("Authorization", "Bearer $token")
                .post("{}".toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(request).execute().use { response ->
                if (response.isSuccessful) ApiResult.Success(Unit) else classifyFailure(response.code)
            }
        }

    /** Wrap a network call so no exception escapes; failures are classified into [ApiResult]. */
    private inline fun <T> safeCall(block: () -> ApiResult<T>): ApiResult<T> =
        try {
            block()
        } catch (_: IOException) {
            ApiResult.NetworkError
        } catch (_: IllegalArgumentException) {
            ApiResult.NetworkError
        } catch (_: Exception) {
            ApiResult.NetworkError
        }
}
