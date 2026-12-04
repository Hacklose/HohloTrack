package com.example.companion.media

import org.webrtc.PeerConnection

/**
 * Maps a PeerConnection ICE connection state to the session stop reason it
 * represents. Only FAILED and DISCONNECTED mean the media path is gone and the
 * session must end as "connection_lost"; every other state (including null) is
 * transient or healthy and yields no action. Pure so JUnit can assert over the
 * libwebrtc enum directly.
 */
fun iceLossReason(state: PeerConnection.IceConnectionState?): String? = when (state) {
    PeerConnection.IceConnectionState.FAILED,
    PeerConnection.IceConnectionState.DISCONNECTED -> "connection_lost"
    else -> null
}
