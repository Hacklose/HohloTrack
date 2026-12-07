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
 */
val PEER_ICE_SERVERS: List<PeerConnection.IceServer> = listOf(
    PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer(),
)

fun peerConnectionConfig(): PeerConnection.RTCConfiguration =
    PeerConnection.RTCConfiguration(PEER_ICE_SERVERS)
