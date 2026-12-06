package com.example.companion.net

/**
 * Android 16 (API 36) asks for ACCESS_LOCAL_NETWORK once when the device talks
 * cleartext to a LAN host; on 31–35 cleartext HTTP needs no runtime tick.
 */
fun needsLocalNetworkPermission(sdkInt: Int, url: String): Boolean =
    cleartextAllowed(url) && sdkInt >= 36

/**
 * Runtime permission carrying the local-network tick: API 36+ ships
 * ACCESS_LOCAL_NETWORK, on 31–35 the Wi-Fi nearby permission stands in.
 */
fun localNetworkPermissionName(sdkInt: Int): String =
    if (sdkInt >= 36) "android.permission.ACCESS_LOCAL_NETWORK"
    else "android.permission.NEARBY_WIFI_DEVICES"
