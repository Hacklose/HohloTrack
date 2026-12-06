package com.example.companion

import org.junit.Test

class UnpairStateTest {
    @Test
    fun unpairedReturnsToPairingScreen() {
        val state = CompanionUiState(
            deviceId = "d-1",
            connectionState = ConnectionState.CONNECTED,
            activeSession = ActiveSession("s-1", "screen", "active"),
            sessionError = "boom",
            joinScreen = "j-1",
            pairing = true,
            error = "old",
        )
        val un = state.unpaired()
        check(un.deviceId == null)
        check(un.connectionState == ConnectionState.DISCONNECTED)
        check(un.activeSession == null)
        check(un.sessionError == null)
        check(un.joinScreen == null)
        check(!un.pairing)
        check(un.error == null)
    }
}
