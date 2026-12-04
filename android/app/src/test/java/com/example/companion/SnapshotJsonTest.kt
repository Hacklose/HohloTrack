package com.example.companion

import com.example.companion.net.snapshotBody
import org.json.JSONObject
import org.junit.Test

class SnapshotJsonTest {
    @Test
    fun bodyContainsBatteryChargingNetwork() {
        val obj = JSONObject(snapshotBody(78, true, Transport.WIFI))
        check(obj.getInt("battery_percent") == 78)
        check(obj.getBoolean("charging") == true)
        check(obj.getString("network") == "wifi")
    }

    @Test
    fun nullChargingSerializesAsJsonNull() {
        val obj = JSONObject(snapshotBody(50, null, Transport.NONE))
        check(obj.isNull("charging"))
        check(obj.getString("network") == "none")
    }

    @Test
    fun cellularUsesWireValue() {
        check(JSONObject(snapshotBody(1, false, Transport.CELLULAR)).getString("network") == "cellular")
    }
}
