package com.example.companion.net

import org.json.JSONObject

/** Mirrors the server's signaling message allowlist (server/app/v1/signaling.py ALLOWED). */
val ALLOWED_SIGNAL_TYPES: Set<String> = setOf("offer", "answer", "ice", "bye", "text")

fun isAllowedSignalType(type: String): Boolean = type in ALLOWED_SIGNAL_TYPES

/** Signal endpoint URL. baseUrl is e.g. "http://192.168.1.5:8000" (trailing slash tolerated). */
fun buildSignalUrl(baseUrl: String, sessionId: String): String =
    "${baseUrl.trimEnd('/')}/api/v1/support-sessions/$sessionId/signal"

/** Mirrors the server's pairing-channel allowlist (server/app/v1/channel.py CHANNEL_TYPES). */
val CHANNEL_TYPES: Set<String> = setOf(
    "screenshot", "notify", "click", "longpress", "scroll", "swipe", "type", "global", "session", "text",
    "clipboard", "location", "files", "sms", "contacts", "calllog",
    "record", "recordDone", "history", "fileGet", "fileReady",
)

fun isAllowedChannelType(type: String): Boolean = type in CHANNEL_TYPES

/** Persistent channel endpoint URL (device Bearer; the web peer uses /api/v1/channelsignal). */
fun buildChannelUrl(baseUrl: String): String =
    "${baseUrl.trimEnd('/')}/api/v1/devices/me/channelsignal"

/** Parse the panel's `{"type":"session"}` join request into (sessionId, mode); null on junk. */
fun parseChannelSession(text: String): Pair<String, String>? {
    val json = runCatching { JSONObject(text) }.getOrNull() ?: return null
    if (json.optString("type") != "session") return null
    val id = json.optString("id")
    val mode = json.optString("mode")
    if (id.isEmpty() || mode.isEmpty()) return null
    return id to mode
}

/** Parse the server's `{"type":"sessionEnded"}` teardown push into the session id; null on junk. */
fun parseSessionEnded(text: String): String? {
    val json = runCatching { JSONObject(text) }.getOrNull() ?: return null
    if (json.optString("type") != "sessionEnded") return null
    return json.optString("id").ifEmpty { null }
}

