package com.example.companion.text

/**
 * Gating logic for text capture: capture only inside an active support session
 * AND while a live notification is shown to the device user (consensual capture).
 */
object TextCaptureGate {
    fun allow(sessionActive: Boolean, notified: Boolean): Boolean = sessionActive && notified

    /** Password fields must never be captured, even inside an active session. */
    fun skipPassword(isPassword: Boolean): Boolean = isPassword
}
