package com.example.companion

import com.example.companion.net.snapshotBodyOrNull
import org.json.JSONObject
import org.junit.Test

class SnapshotSenderTest {
    @Test
    fun skipsWhenBatteryUnknown() {
        val snapshot = DeviceSnapshot(null, true, Transport.WIFI, "2026-01-01T00:00:00Z")
        check(snapshotBodyOrNull(snapshot) == null)
    }

    @Test
    fun buildsBodyWhenBatteryKnown() {
        val snapshot = DeviceSnapshot(42, false, Transport.ETHERNET, "2026-01-01T00:00:00Z")
        val body = snapshotBodyOrNull(snapshot)
        check(body != null)
        val obj = JSONObject(body)
        check(obj.getInt("battery_percent") == 42)
        check(obj.getBoolean("charging") == false)
        check(obj.getString("network") == "ethernet")
    }
}
