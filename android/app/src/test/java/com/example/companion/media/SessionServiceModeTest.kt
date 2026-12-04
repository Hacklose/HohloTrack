package com.example.companion.media

import org.junit.Test

class SessionServiceModeTest {
    @Test fun nullExtraStopsNeverScreen() { check(SessionServiceMode.resolve(null) == null) }
    @Test fun emptyExtraStops() { check(SessionServiceMode.resolve("") == null) }
    @Test fun blankExtraStops() { check(SessionServiceMode.resolve("   ") == null) }
    @Test fun screenResolves() { check(SessionServiceMode.resolve("screen") == "screen") }
    @Test fun cameraResolves() { check(SessionServiceMode.resolve("camera") == "camera") }
    @Test fun micResolves() { check(SessionServiceMode.resolve("mic") == "mic") }
}
