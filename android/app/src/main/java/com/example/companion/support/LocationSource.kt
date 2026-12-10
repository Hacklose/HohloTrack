package com.example.companion.support

import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Handler
import android.os.Looper

/**
 * Passive-location watcher: keeps the newest cached fix and pushes channel frames
 * through [send]. A fix is pushed whenever the OS reports a change, plus on a
 * fixed cadence ([TICK_MS]) and on demand ([pushNow]) so the panel sees a fresh
 * coordinate even when the phone is stationary and the provider never fires
 * another [onLocationChanged].
 */
class LocationSource(
    private val context: Context,
    private val send: (String) -> Unit,
) : LocationListener {

    private var lastFix: Location? = null
    private val handler = Handler(Looper.getMainLooper())
    /** Coordinate key of the last sent fix (rounded to ~11 m); null until the first send. */
    private var lastSentKey: String? = null
    /** How many times the current [lastSentKey] has already been pushed. */
    private var lastKeySentCount = 0

    private val ticker = object : Runnable {
        override fun run() {
            pushNow()
            handler.postDelayed(this, TICK_MS)
        }
    }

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
        refreshLastFix(manager)
        lastFix?.let { push(it) }
        handler.postDelayed(ticker, TICK_MS)
    }

    /** Push the freshest available fix immediately (session start + the periodic tick). */
    fun pushNow() {
        val manager = context.getSystemService(LocationManager::class.java)
        if (lastFix == null && manager != null) refreshLastFix(manager)
        lastFix?.let { push(it) }
    }

    override fun onLocationChanged(location: Location) {
        lastFix = location
        push(location)
    }

    private fun refreshLastFix(manager: LocationManager) {
        // getLastKnownLocation throws SecurityException without a location permission
        // (granted later in the wizard), so guard it like the registration calls above.
        lastFix = runCatching {
            manager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)
                ?: manager.getLastKnownLocation(LocationManager.GPS_PROVIDER)
                ?: manager.getLastKnownLocation(LocationManager.PASSIVE_PROVIDER)
        }.getOrNull()
    }

    private fun push(location: Location) {
        val key = coordinateKey(location.latitude, location.longitude)
        if (key == lastSentKey) {
            // Same place: after [LOCATION_REPEAT_LIMIT] pushes, stop transmitting until it
            // actually moves, so a stationary phone stops burning radio/battery per tick.
            if (lastKeySentCount >= LOCATION_REPEAT_LIMIT) return
            lastKeySentCount += 1
        } else {
            lastSentKey = key
            lastKeySentCount = 1
        }
        val age = (System.currentTimeMillis() - location.time).coerceAtLeast(0L)
        send(locationJson(location.latitude, location.longitude, age))
    }

    /** Exact coordinate key: only a bit-for-bit identical fix counts as "same place". */
    private fun coordinateKey(lat: Double, lon: Double): String = "$lat,$lon"

    fun stop() {
        handler.removeCallbacks(ticker)
        runCatching {
            context.getSystemService(LocationManager::class.java)?.removeUpdates(this)
        }
    }

    companion object {
        /** Periodic push cadence so the panel always has a fresh coordinate. */
        private const val TICK_MS = 15_000L
        /** Push the same coordinate at most this many times, then wait for a real change. */
        private const val LOCATION_REPEAT_LIMIT = 3
    }
}
