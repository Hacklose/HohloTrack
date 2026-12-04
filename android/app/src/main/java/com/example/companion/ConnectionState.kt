package com.example.companion

/** Default self-hosted server URL, used only when nothing is persisted. */
const val DEFAULT_SERVER_URL = "http://192.168.1.100:8000"

/** Live network connection state, kept distinct from pairing state ([CompanionUiState.deviceId]). */
enum class ConnectionState { DISCONNECTED, CONNECTING, CONNECTED }

/** Pure transition for a single telemetry POST outcome: 2xx -> CONNECTED, otherwise DISCONNECTED. */
fun nextConnectionState(postSucceeded: Boolean): ConnectionState =
    if (postSucceeded) ConnectionState.CONNECTED else ConnectionState.DISCONNECTED
