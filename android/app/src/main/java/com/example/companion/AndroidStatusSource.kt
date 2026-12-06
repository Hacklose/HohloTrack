package com.example.companion

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.view.WindowManager

class AndroidStatusSource(context: Context) : StatusSource {
    private val appContext = context.applicationContext

    override fun read(): RawStatus {
        val battery = appContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val charging = when (battery?.getIntExtra(BatteryManager.EXTRA_STATUS, -1)) {
            BatteryManager.BATTERY_STATUS_CHARGING, BatteryManager.BATTERY_STATUS_FULL -> true
            BatteryManager.BATTERY_STATUS_DISCHARGING, BatteryManager.BATTERY_STATUS_NOT_CHARGING -> false
            else -> null
        }
        val metrics = appContext.getSystemService(WindowManager::class.java)
            ?.currentWindowMetrics?.bounds
        return RawStatus(
            battery?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1),
            battery?.getIntExtra(BatteryManager.EXTRA_SCALE, -1), charging, network(),
            metrics?.width() ?: 1080, metrics?.height() ?: 2400,
        )
    }

    private fun network(): Transport {
        return try {
            val manager = appContext.getSystemService(ConnectivityManager::class.java) ?: return Transport.UNKNOWN
            val active = manager.activeNetwork ?: return Transport.NONE
            val caps = manager.getNetworkCapabilities(active) ?: return Transport.UNKNOWN
            when {
                caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) -> Transport.OTHER
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> Transport.WIFI
                caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> Transport.CELLULAR
                caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> Transport.ETHERNET
                else -> Transport.OTHER
            }
        } catch (_: SecurityException) { Transport.UNKNOWN }
    }
}
