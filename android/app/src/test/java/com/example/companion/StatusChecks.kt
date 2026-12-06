package com.example.companion

import com.example.companion.net.snapshotBody
import org.json.JSONObject
import java.time.Instant

// Shared checks: executable without Android SDK, and called by JUnit.
object StatusChecks {
    fun zero() { check(batteryPercent(0, 100) == 0) }
    fun full() { check(batteryPercent(100, 100) == 100) }
    fun scaled() { check(batteryPercent(1, 2) == 50) }
    fun invalid() {
        check(batteryPercent(-1, 100) == null)
        check(batteryPercent(101, 100) == null)
        check(batteryPercent(0, 0) == null)
        check(batteryPercent(null, 100) == null)
    }
    fun missing() {
        val sample = SnapshotCollector(StatusSource { RawStatus(null, null, null, Transport.UNKNOWN) })
            .collect()
        check(sample.battery_percent == null && sample.charging == null)
        check(sample.network == Transport.UNKNOWN)
    }
    fun charging() {
        val sample = SnapshotCollector(StatusSource { RawStatus(50, 100, true, Transport.WIFI) }).collect()
        check(sample.charging == true && sample.battery_percent == 50)
        check(SnapshotCollector(StatusSource { RawStatus(50, 100, false, Transport.NONE) }).collect().charging == false)
    }
    fun network() {
        check(Transport.entries.map { it.wire } == listOf("wifi", "cellular", "ethernet", "none", "other", "unknown"))
    }
    fun time() {
        var instant = Instant.parse("2026-01-01T12:00:00Z")
        val collector = SnapshotCollector(StatusSource { RawStatus(50, 100, false, Transport.WIFI) }) { instant }
        val first = collector.collect()
        instant = instant.plusSeconds(1)
        val second = collector.collect()
        check(first.collected_at == "2026-01-01T12:00:00Z")
        check(second.collected_at == "2026-01-01T12:00:01Z")
    }

    fun metrics() {
        val sample = SnapshotCollector(StatusSource { RawStatus(50, 100, true, Transport.WIFI, 1080, 2400) })
            .collect()
        check(sample.screen_w == 1080 && sample.screen_h == 2400)
        val obj = JSONObject(snapshotBody(78, true, Transport.WIFI, 1080, 2400))
        check(obj.getInt("screen_w") == 1080 && obj.getInt("screen_h") == 2400)
    }
}
