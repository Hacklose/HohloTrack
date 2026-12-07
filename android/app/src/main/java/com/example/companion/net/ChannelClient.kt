package com.example.companion.net

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * OkHttp WebSocket wrapper for the persistent pairing channel (device ⇄ panel).
 *
 * The channel is the backbone for every panel-driven feature — session requests,
 * notifications, text, screenshots, clipboard, … — so it must stay up. Two things
 * keep it healthy:
 *  - [pingIntervalSeconds]: a client-side WebSocket ping so idle sockets are not
 *    reaped by the phone's network stack (Doze, NAT, carrier), which is what used
 *    to drop the connection after a couple of minutes.
 *  - Automatic reconnect with exponential backoff on any drop other than an
 *    explicit [close] or a server auth/kind rejection (4001/4004).
 */
class ChannelClient(
    // Keepalive ping cadence. 20s let the socket sit idle long enough that the
    // phone's WiFi/Doze stack aborted it (SocketException "Software caused
    // connection abort") before the first ping. 10s keeps the connection warm
    // without risking false pong-timeouts on a flaky link (OkHttp cancels the
    // socket if a pong is not seen within one interval).
    pingIntervalSeconds: Long = 10,
) {
    private val client = OkHttpClient.Builder()
        .pingInterval(pingIntervalSeconds, TimeUnit.SECONDS)
        .build()

    private val reconnectExecutor: ScheduledExecutorService =
        Executors.newSingleThreadScheduledExecutor { runnable ->
            Thread(runnable, "channel-reconnect").apply { isDaemon = true }
        }

    private var socket: WebSocket? = null
    private var url: String? = null
    private var token: String? = null
    private var onMessage: ((String) -> Unit)? = null
    private var onClose: ((code: Int, reason: String) -> Unit)? = null
    private var onFailure: ((Throwable) -> Unit)? = null
    private var onStatus: ((String) -> Unit)? = null

    /** Set once [close] is called; the client then stops reconnecting. */
    private var closed = true

    private var reconnectAttempts = 0

    fun connect(
        url: String,
        token: String,
        onMessage: (String) -> Unit,
        onClose: (code: Int, reason: String) -> Unit,
        onFailure: (Throwable) -> Unit,
        onStatus: (String) -> Unit = {},
    ) {
        this.url = url
        this.token = token
        this.onMessage = onMessage
        this.onClose = onClose
        this.onFailure = onFailure
        this.onStatus = onStatus
        this.closed = false
        this.reconnectAttempts = 0
        // A second connect() on the same instance (e.g. re-pair without a process
        // restart) must replace the previous socket, otherwise the server evicts the
        // older one and both sides reconnect forever.
        socket?.close(1000, "replaced")
        socket = null
        onStatus("канал: подключение к $url")
        openSocket()
    }

    private fun openSocket() {
        if (closed) return
        val u = url ?: return
        val t = token ?: return
        val request = Request.Builder().url(u).header("Authorization", "Bearer $t").build()
        socket = client.newWebSocket(request, listener)
    }

    private val listener = object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
            if (socket !== webSocket) return
            reconnectAttempts = 0
            onStatus?.invoke("канал: подключен (HTTP ${response.code})")
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            if (socket !== webSocket) return
            onMessage?.invoke(text)
        }

        override fun onMessage(webSocket: WebSocket, bytes: ByteString) = Unit // binary ignored

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
            if (socket !== webSocket) return // stale close from a replaced socket
            socket = null
            onStatus?.invoke("канал: закрыт code=$code reason=$reason")
            onClose?.invoke(code, reason)
            // 4001 = bad/revoked token, 4004 = wrong kind: reconnecting would just
            // loop forever, so stop and let the ViewModel re-pair.
            if (code == 4001 || code == 4004) {
                closed = true
                return
            }
            scheduleReconnect()
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
            if (socket !== webSocket) return
            onStatus?.invoke("канал: ошибка ${t.javaClass.simpleName}: ${t.message}")
            onFailure?.invoke(t)
            // OkHttp always follows onFailure with onClosed, which owns the reconnect,
            // so a single drop schedules a single reconnect.
        }
    }

    private fun scheduleReconnect() {
        if (closed) return
        val delayMs = reconnectDelayMs(reconnectAttempts)
        reconnectAttempts++
        onStatus?.invoke("канал: переподключение через ${delayMs}мс (попытка $reconnectAttempts)")
        reconnectExecutor.schedule({
            if (closed) return@schedule
            runCatching { openSocket() }
        }, delayMs, TimeUnit.MILLISECONDS)
    }

    /** Exponential backoff: 1s, 2s, 4s, 8s, 16s, then capped at 30s. */
    private fun reconnectDelayMs(attempt: Int): Long {
        val shift = attempt.coerceAtMost(5)
        return (1000L shl shift).coerceAtMost(30_000L)
    }

    /** Send a channel JSON message, but only if its "type" is in the channel allowlist. */
    fun send(json: String): Boolean {
        val type = runCatching { JSONObject(json).optString("type") }.getOrNull() ?: return false
        if (type !in CHANNEL_TYPES) return false
        return socket?.send(json) ?: false
    }

    fun close(code: Int = 1000, reason: String = "") {
        closed = true
        socket?.close(code, reason)
        socket = null
    }
}
