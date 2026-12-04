package com.example.companion.media

import org.junit.Test
import org.webrtc.PeerConnection

class IceLossTest {
    @Test fun failedMapsToConnectionLost() {
        check(iceLossReason(PeerConnection.IceConnectionState.FAILED) == "connection_lost")
    }

    @Test fun disconnectedMapsToConnectionLost() {
        check(iceLossReason(PeerConnection.IceConnectionState.DISCONNECTED) == "connection_lost")
    }

    @Test fun healthyStatesMapToNull() {
        for (state in listOf(
            PeerConnection.IceConnectionState.NEW,
            PeerConnection.IceConnectionState.CHECKING,
            PeerConnection.IceConnectionState.CONNECTED,
            PeerConnection.IceConnectionState.COMPLETED,
            PeerConnection.IceConnectionState.CLOSED,
        )) {
            check(iceLossReason(state) == null) { "expected null for $state" }
        }
    }

    @Test fun nullStateMapsToNull() {
        check(iceLossReason(null) == null)
    }
}
