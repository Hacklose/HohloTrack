package com.example.companion.support

import android.Manifest
import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle

/**
 * Passive-location watcher: keeps the newest cached fix and pushes channel
 * frames through [send] (started by the ViewModel when the service connects).
 */
class LocationSource(
    private val context: Context,
    private val send: (String) -> Unit,
) : LocationListener {

    private var lastFix: Location? = null

    fun start() {
        val manager = context.getSystemService(LocationManager::class.java) ?: return
        runCatching {
            // GPS alone needs a satellite fix (rare indoors); NETWORK_PROVIDER gives a
            // cell/Wi-Fi fix almost immediately, and PASSIVE reuses any fix another app
            // has already obtained. Together they make "location" work on a phone sitting
            // on a desk where GPS never locks.
            manager.requestLocationUpdates(
                LocationManager.NETWORK_PROVIDER,
                5_000L,
                100f,
                this,
            )
            manager.requestLocationUpdates(
                LocationManager.GPS_PROVIDER,
                5_000L,
                100f,
                this,
            )
            manager.requestLocationUpdates(
                LocationManager.PASSIVE_PROVIDER,
                5_000L,
                0f,
                this,
            )
        }
        // getLastKnownLocation throws SecurityException without a location permission
        // (granted later in the wizard), so guard it like the registration calls above.
        lastFix = runCatching {
            manager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)
                ?: manager.getLastKnownLocation(LocationManager.GPS_PROVIDER)
                ?: manager.getLastKnownLocation(LocationManager.PASSIVE_PROVIDER)
        }.getOrNull()
        lastFix?.let { push(it) }
    }

    override fun onLocationChanged(location: Location) {
        lastFix = location
        push(location)
    }

    private fun push(location: Location) {
        val age = (System.currentTimeMillis() - location.time).coerceAtLeast(0L)
        send(locationJson(location.latitude, location.longitude, age))
    }

    fun stop() {
        runCatching {
            context.getSystemService(LocationManager::class.java)?.removeUpdates(this)
        }
    }
}
