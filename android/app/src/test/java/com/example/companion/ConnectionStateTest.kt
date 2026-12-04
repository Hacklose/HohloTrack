package com.example.companion

import org.junit.Test

class ConnectionStateTest {
    @Test
    fun enumHasExactlyThreeStates() {
        check(
            ConnectionState.entries.toList() ==
                listOf(ConnectionState.DISCONNECTED, ConnectionState.CONNECTING, ConnectionState.CONNECTED)
        )
    }

    @Test
    fun successfulPostMapsToConnected() {
        check(nextConnectionState(true) == ConnectionState.CONNECTED)
    }

    @Test
    fun failedPostMapsToDisconnected() {
        check(nextConnectionState(false) == ConnectionState.DISCONNECTED)
    }
}
