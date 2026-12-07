package com.example.companion.support

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder

/**
 * Map the handset manufacturer to its OEM autostart settings screen (Xiaomi/MIUI,
 * Poco/Redmi). Null means "fall back to the app details screen" (the caller opens
 * `ACTION_APPLICATION_DETAILS_SETTINGS`).
 */
/** Pure: OEM autostart component class by manufacturer; null → details-screen fallback. */
fun autostartComponentClass(manufacturer: String): String? =
    when (manufacturer.lowercase()) {
        "xiaomi", "redmi", "poco" -> "miui.settings.activity.AutoStartActivity"
        else -> null
    }

/** Build the launchable autostart Intent for this handset (null → details fallback). */
fun autostartIntent(manufacturer: String): Intent? {
    val cls = autostartComponentClass(manufacturer) ?: return null
    return Intent().apply { setComponent(ComponentName("", cls)) }
}

/**
 * Foreground keep-alive: pins a low-importance notification so Android keeps the
 * app process (and thus the pairing-channel WebSocket) alive while the phone is
 * backgrounded or the screen is off. Without it, Doze / aggressive OEM battery
 * managers abort the long-lived socket ("SocketException: Software caused
 * connection abort") while short-lived HTTP telemetry keeps working.
 */
class KeepAliveService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "Companion", NotificationManager.IMPORTANCE_MIN)
        )
        val notification = Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Устройство подключено")
            .setContentText("Канал активен для веб-панели")
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build()
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        return START_STICKY
    }

    override fun onDestroy() {
        runCatching {
            (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIFICATION_ID)
        }
        super.onDestroy()
    }

    companion object {
        const val CHANNEL_ID = "keepalive"
        const val NOTIFICATION_ID = 2

        /** Start (or re-pin) the foreground keep-alive. Safe to call repeatedly. */
        fun start(context: Context) {
            context.startForegroundService(Intent(context, KeepAliveService::class.java))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, KeepAliveService::class.java))
        }
    }
}
