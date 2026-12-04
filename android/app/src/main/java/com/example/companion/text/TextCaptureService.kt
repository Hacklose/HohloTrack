package com.example.companion.text

import android.accessibilityservice.AccessibilityService
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.view.accessibility.AccessibilityEvent
import org.json.JSONObject

/**
 * Captures text the user types in other apps, gated by [TextCaptureGate]: only in an
 * active session AND while the transparency notification is live. Emits signaling
 * messages of type "text" through [signaling] (wired to SignalingClient by the app).
 */
class TextCaptureService : AccessibilityService() {
    /** Set by the app when a support session is active. */
    var sessionActive: Boolean = false

    /** Set by the app while the "text capture" notification is shown. */
    var notified: Boolean = false

    /** Callback for signaling messages; wired to SignalingClient by the app. */
    var signaling: (String) -> Unit = {}

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED) return
        if (!TextCaptureGate.allow(sessionActive, notified)) return
        if (TextCaptureGate.skipPassword(event.isPassword)) return
        val text = event.text.joinToString(" ").trim()
        if (text.isEmpty()) return
        signaling(JSONObject().put("type", "text").put("data", text).toString())
    }

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        dismissCaptureNotification()
        instance = null
        super.onDestroy()
    }

    /** Show the "text capture in progress" notification and mark it live. */
    fun postCaptureNotification() {
        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "Text capture", NotificationManager.IMPORTANCE_LOW)
        )
        val notification = Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Android Device Companion")
            .setContentText("Идёт перехват текста")
            .setSmallIcon(android.R.drawable.ic_menu_recent_history)
            .setOngoing(true)
            .build()
        manager.notify(NOTIFICATION_ID, notification)
        notified = true
    }

    fun dismissCaptureNotification() {
        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        manager.cancel(NOTIFICATION_ID)
        notified = false
    }

    companion object {
        private const val CHANNEL_ID = "text_capture"
        private const val NOTIFICATION_ID = 1001

        /** The running service, reachable by the ViewModel while a session is active. */
        var instance: TextCaptureService? = null
    }
}
