package com.example.companion.net

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONObject

/** Build the OkHttp WebSocket request carrying the signaling token in the Authorization header. */
fun signalRequest(url: String, token: String): Request =
    Request.Builder().url(url).header("Authorization", "Bearer $token").build()

/** OkHttp WebSocket wrapper for the support-session signaling relay. */
class SignalingClient(private val client: OkHttpClient = OkHttpClient()) {
    private var socket: WebSocket? = null

    fun connect(
        url: String,
        token: String,
        onMessage: (String) -> Unit,
        onClose: (code: Int, reason: String) -> Unit,
        onFailure: (Throwable) -> Unit,
    ) {
        val request = signalRequest(url, token)
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) = onMessage(text)
            override fun onMessage(webSocket: WebSocket, bytes: ByteString) = Unit // binary ignored
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = onClose(code, reason)
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = onFailure(t)
        })
    }

    /** Send a signal JSON message, but only if its "type" is in the allowlist. */
    fun send(json: String): Boolean {
        val type = runCatching { JSONObject(json).optString("type") }.getOrNull() ?: return false
        if (type !in ALLOWED_SIGNAL_TYPES) return false
        return socket?.send(json) ?: false
    }

    fun close(code: Int = 1000, reason: String = "") {
        socket?.close(code, reason)
        socket = null
    }
}
