package com.example.companion.net

/** Mirrors the server's signaling message allowlist (server/app/v1/signaling.py ALLOWED). */
val ALLOWED_SIGNAL_TYPES: Set<String> = setOf("offer", "answer", "ice", "bye", "text")

fun isAllowedSignalType(type: String): Boolean = type in ALLOWED_SIGNAL_TYPES

/** Signal endpoint URL. baseUrl is e.g. "http://192.168.1.5:8000" (trailing slash tolerated). */
fun buildSignalUrl(baseUrl: String, sessionId: String, token: String): String =
    "${baseUrl.trimEnd('/')}/api/v1/support-sessions/$sessionId/signal?token=$token"
