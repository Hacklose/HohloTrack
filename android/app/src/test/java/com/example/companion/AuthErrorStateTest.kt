package com.example.companion

import org.junit.Test

class AuthErrorStateTest {
    @Test
    fun testAuthErrorClearsToken() {
        val state = CompanionUiState(
            deviceId = "dev-1",
            connectionState = ConnectionState.CONNECTED,
            activeSession = ActiveSession("s-1", "screen", "active"),
        )
        val cleared = state.clearedForAuthError()
        check(cleared.deviceId == null) { "deviceId must be null, got ${cleared.deviceId}" }
        check(cleared.connectionState == ConnectionState.DISCONNECTED) {
            "connectionState must be DISCONNECTED, got ${cleared.connectionState}"
        }
        check(cleared.activeSession == null) { "activeSession must be null" }
        check(cleared.error != null) { "error must be set" }
    }
}
