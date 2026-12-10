package com.example.companion.media

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder

/**
 * Maps a media mode string to its manifest foreground-service type name.
 * Kept as a pure string mapping (the ServiceInfo int constants are Android
 * runtime constants unavailable in JUnit), so Task 3 and tests can assert on it.
 */
object SessionServiceType {
    fun typeName(mode: String): String = when (mode) {
        "screen" -> "mediaProjection"
        "camera" -> "camera"
        "mic" -> "microphone"
        "files", "sms", "contacts", "calllog" -> "location"
        "location" -> "location"
        else -> "none"
    }
}

/**
 * Resolves the media modes a foreground-service start intent carries. An empty or
 * missing extra yields null so the service can stop itself instead of defaulting to
 * a mode — a null intent must never become "screen" (phantom session after process
 * death). Pure so JUnit can assert the decision without an Android runtime.
 */
object SessionServiceMode {
    fun resolve(modes: List<String>?): Set<String>? =
        modes?.filter { it.isNotBlank() }?.toSet()?.takeIf { it.isNotEmpty() }
}

/**
 * Foreground service that holds foreground state for the duration of one or more media
 * sessions (screen / camera / microphone). Shows a persistent "Активный сеанс"
 * notification and registers the combined foreground-service types required by
 * Android 14+ while the captures are active (camera + microphone may run at once).
 */
class SessionService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val modes = SessionServiceMode.resolve(intent?.getStringArrayListExtra(EXTRA_MODES))
        if (modes == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        createChannel()
        val notification = Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Активный сеанс")
            .setContentText(modes.sorted().joinToString(", "))
            .setSmallIcon(android.R.drawable.ic_menu_camera)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setVisibility(Notification.VISIBILITY_SECRET)
            .build()
        startForeground(NOTIFICATION_ID, notification, combinedType(modes))
        return START_STICKY
    }

    override fun onDestroy() {
        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        manager.cancel(NOTIFICATION_ID)
        super.onDestroy()
    }

    private fun createChannel() {
        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "Session", NotificationManager.IMPORTANCE_MIN)
        )
    }

    private fun serviceType(mode: String): Int = when (mode) {
        "screen" -> ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
        "camera" -> ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
        "mic" -> ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        "files", "sms", "contacts", "calllog", "location" -> ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        else -> 0
    }

    private fun combinedType(modes: Set<String>): Int =
        modes.fold(0) { acc, mode -> acc or serviceType(mode) }

    companion object {
        const val CHANNEL_ID = "session"
        const val NOTIFICATION_ID = 1
        private const val EXTRA_MODES = "modes"

        fun start(context: Context, modes: Set<String>) {
            val intent = Intent(context, SessionService::class.java)
                .putStringArrayListExtra(EXTRA_MODES, ArrayList(modes))
            context.startForegroundService(intent)
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, SessionService::class.java))
        }
    }
}
