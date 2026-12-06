package com.example.companion

import com.example.companion.support.autostartComponentClass
import org.junit.Test

/** OEM autostart resolver: Xiaomi opens the MIUI AutoStartActivity; others fall back. */
class KeepAliveTest {

    @Test
    fun xiaomiOpensAutostartScreen() {
        check(autostartComponentClass("Xiaomi") == "miui.settings.activity.AutoStartActivity")
    }

    @Test
    fun googleFallsBackToDetails() {
        check(autostartComponentClass("Google") == null)
    }

    @Test
    fun junkManufacturerFallsBack() {
        check(autostartComponentClass("Junk Co") == null)
    }
}
