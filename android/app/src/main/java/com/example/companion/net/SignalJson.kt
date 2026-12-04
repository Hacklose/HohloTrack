package com.example.companion.net

import org.json.JSONObject

/** Serialize the signaling messages the server relays to the support panel, mirroring
 *  the inline JSON emitted by media/ScreenPeer (kept byte-identical). */

fun offerJson(sdpType: String, sdp: String): String =
    JSONObject()
        .put("type", "offer")
        .put("sdp", JSONObject()
            .put("type", sdpType)
            .put("sdp", sdp))
        .toString()

fun answerJson(sdpType: String, sdp: String): String =
    JSONObject()
        .put("type", "answer")
        .put("sdp", JSONObject()
            .put("type", sdpType)
            .put("sdp", sdp))
        .toString()

fun iceJson(sdpMid: String?, sdpMLineIndex: Int, candidate: String): String =
    JSONObject()
        .put("type", "ice")
        .put("candidate", JSONObject()
            .put("sdpMid", sdpMid ?: JSONObject.NULL)
            .put("sdpMLineIndex", sdpMLineIndex)
            .put("candidate", candidate))
        .toString()

fun byeJson(): String =
    JSONObject()
        .put("type", "bye")
        .toString()
