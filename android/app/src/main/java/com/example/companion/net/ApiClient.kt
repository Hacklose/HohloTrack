package com.example.companion.net

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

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

class ApiClient(private val client: OkHttpClient = OkHttpClient()) {
    /** Exchange a pairing code for a device token (POST `/api/v1/pair/claim`). */
    fun claim(baseUrl: String, code: String): Claim? {
        val body = JSONObject().put("code", code).toString()
        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/v1/pair/claim")
            .post(body.toRequestBody("application/json".toMediaType()))
            .build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return null
            return parseClaim(response.body?.string() ?: return null)
        }
    }
}
