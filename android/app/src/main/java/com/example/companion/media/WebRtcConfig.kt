package com.example.companion.media

import org.webrtc.PeerConnection

/**
 * Shared WebRTC peer configuration. Every peer (camera/screen/mic) builds its
 * PeerConnection from [peerConnectionConfig].
 *
 * A STUN server lets ICE discover server-reflexive (srflx) candidates in addition
 * to host candidates. Without it, host candidates are the only option, and on many
 * LANs those are mDNS-obfuscated (`.local`) or unreachable (AP isolation), so no
 * candidate pair ever forms and media never flows — which surfaces on the panel as
 * "camera/screen/mic start on the phone but nothing displays".
 *
 * A TURN relay is added when [turnHost] is non-null, so media keeps flowing when
 * the direct peer-to-peer path is blocked (VPN, NAT, different networks).
 */

const val TURN_PORT = 3478
const val TURN_USERNAME = "hohlotrack"
const val TURN_PASSWORD = "turnpass"

/** Hostname of the TURN relay, derived from the device's configured server URL. */
fun turnHostFromServerUrl(serverUrl: String?): String? =
    serverUrl?.let { runCatching { java.net.URI(it).host }.getOrNull() }

fun peerConnectionConfig(turnHost: String? = null): PeerConnection.RTCConfiguration {
    val servers = mutableListOf(
        PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer(),
    )
    if (!turnHost.isNullOrBlank()) {
        servers.add(
            PeerConnection.IceServer.builder("turn:$turnHost:$TURN_PORT")
                .setUsername(TURN_USERNAME)
                .setPassword(TURN_PASSWORD)
                .createIceServer(),
        )
    }
    return PeerConnection.RTCConfiguration(servers)
}
