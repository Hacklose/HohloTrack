package com.example.companion

import java.time.Instant
import kotlin.math.roundToInt

enum class Transport(val wire: String) {
    WIFI("wifi"), CELLULAR("cellular"), ETHERNET("ethernet"), NONE("none"), OTHER("other"), UNKNOWN("unknown")
}

data class RawStatus(
    val level: Int?,
    val scale: Int?,
    val charging: Boolean?,
    val network: Transport,
    val screenW: Int = 1080,
    val screenH: Int = 2400,
)
data class DeviceSnapshot(
    val battery_percent: Int?,
    val charging: Boolean?,
    val network: Transport,
    val collected_at: String,
    val screen_w: Int = 1080,
    val screen_h: Int = 2400,
)
fun interface StatusSource { fun read(): RawStatus }

fun batteryPercent(level: Int?, scale: Int?): Int? {
    if (level == null || scale == null || scale <= 0 || level !in 0..scale) return null
    return (100.0 * level / scale).roundToInt()
}

class SnapshotCollector(private val source: StatusSource, private val now: () -> Instant = Instant::now) {
    fun collect(): DeviceSnapshot {
        val raw = source.read()
        return DeviceSnapshot(
            batteryPercent(raw.level, raw.scale),
            raw.charging,
            raw.network,
            now().toString(),
            raw.screenW,
            raw.screenH,
        )
    }
}
