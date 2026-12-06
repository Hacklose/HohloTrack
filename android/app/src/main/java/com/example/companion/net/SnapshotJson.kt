package com.example.companion.net

import com.example.companion.Transport
import org.json.JSONObject

/** Serialize a telemetry snapshot to the body the server's POST /devices/me/snapshot expects.
 *  battery_percent is required (int) by the server, so it is non-null here; the sender
 *  skips posting when the device cannot read the battery. */
fun snapshotBody(
    batteryPercent: Int,
    charging: Boolean?,
    network: Transport,
    screenW: Int = 1080,
    screenH: Int = 2400,
): String {
    return JSONObject()
        .put("battery_percent", batteryPercent)
        .put("charging", charging ?: JSONObject.NULL)
        .put("network", network.wire)
        .put("screen_w", screenW)
        .put("screen_h", screenH)
        .toString()
}
