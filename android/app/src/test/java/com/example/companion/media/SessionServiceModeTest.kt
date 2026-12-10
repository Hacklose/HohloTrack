package com.example.companion.media

import org.junit.Test

class SessionServiceModeTest {
    @Test fun nullExtraStopsNeverScreen() { check(SessionServiceMode.resolve(null) == null) }
    @Test fun emptyExtraStops() { check(SessionServiceMode.resolve(listOf()) == null) }
    @Test fun blankExtraStops() { check(SessionServiceMode.resolve(listOf("   ")) == null) }
    @Test fun blankEntriesFilteredOut() { check(SessionServiceMode.resolve(listOf("screen", "  ")) == setOf("screen")) }
    @Test fun screenResolves() { check(SessionServiceMode.resolve(listOf("screen")) == setOf("screen")) }
    @Test fun cameraResolves() { check(SessionServiceMode.resolve(listOf("camera")) == setOf("camera")) }
    @Test fun micResolves() { check(SessionServiceMode.resolve(listOf("mic")) == setOf("mic")) }
    @Test fun cameraAndMicCombine() { check(SessionServiceMode.resolve(listOf("camera", "mic")) == setOf("camera", "mic")) }
}
