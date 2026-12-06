package com.example.companion.net

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONObject

/** OkHttp WebSocket wrapper for the persistent pairing channel (device ⇄ panel). */
class ChannelClient(private val client: OkHttpClient = OkHttpClient()) {
    private var socket: WebSocket? = null

    fun connect(
        url: String,
        token: String,
        onMessage: (String) -> Unit,
        onClose: (code: Int, reason: String) -> Unit,
        onFailure: (Throwable) -> Unit,
    ) {
        val request = Request.Builder().url(url).header("Authorization", "Bearer $token").build()
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) = onMessage(text)
            override fun onMessage(webSocket: WebSocket, bytes: ByteString) = Unit // binary ignored
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = onClose(code, reason)
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = onFailure(t)
        })
    }

    /** Send a channel JSON message, but only if its "type" is in the channel allowlist. */
    fun send(json: String): Boolean {
        val type = runCatching { JSONObject(json).optString("type") }.getOrNull() ?: return false
        if (type !in CHANNEL_TYPES) return false
        return socket?.send(json) ?: false
    }

    fun close(code: Int = 1000, reason: String = "") {
        socket?.close(code, reason)
        socket = null
    }
}
