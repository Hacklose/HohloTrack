package com.example.companion

import com.example.companion.media.Modes
import org.junit.Test

class ModesTest {
    @Test
    fun audioDisabledByDefault() {
        check(!Modes().isAudioEnabled)
    }

    @Test
    fun audioEnableThenDisable() {
        val m = Modes()
        m.setAudioEnabled(true)
        check(m.isAudioEnabled)
        m.setAudioEnabled(false)
        check(!m.isAudioEnabled)
    }
}
