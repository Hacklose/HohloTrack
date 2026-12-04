package com.example.companion

import org.junit.Test

class AuthErrorStateTest {
    // Covers only the pure state transition. The onAuthError() side effects
    // (tokenStore.clear(), stored = null, telemetryJob?.cancel()) are not covered by pure-JVM
    // tests — they require a DI/Robolectric refactor beyond this task's scope.
    @Test
    fun testClearedForAuthErrorResetsStateToPairing() {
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
