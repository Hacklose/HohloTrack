package com.example.companion

import com.example.companion.net.localNetworkPermissionName
import com.example.companion.net.needsLocalNetworkPermission
import org.junit.Test

class NetworkPermissionTest {
    @Test
    fun api36LanNeedsLocalNetworkTick() {
        check(needsLocalNetworkPermission(36, "http://192.168.1.100:8000"))
        check(!needsLocalNetworkPermission(31, "http://192.168.1.100:8000"))
        check(!needsLocalNetworkPermission(36, "http://example.com:8000"))
    }

    @Test
    fun permissionNameResolvesPerSdk() {
        check(localNetworkPermissionName(36) == "android.permission.ACCESS_LOCAL_NETWORK")
        check(localNetworkPermissionName(33) == "android.permission.NEARBY_WIFI_DEVICES")
    }
}
