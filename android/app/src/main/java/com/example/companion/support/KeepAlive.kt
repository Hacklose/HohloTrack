package com.example.companion.support

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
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

/** Companion service: a bound service keeps the app process resident. */
class KeepAliveService : android.app.Service() {

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        /** Bind the keep-alive companion when the app shell starts. */
        fun bind(context: Context) {
            context.bindService(
                Intent(context, KeepAliveService::class.java),
                object : ServiceConnection {
                    override fun onServiceConnected(name: ComponentName?, service: IBinder?) = Unit
                    override fun onServiceDisconnected(name: ComponentName?) = Unit
                },
                Context.BIND_AUTO_CREATE,
            )
        }
    }
}
