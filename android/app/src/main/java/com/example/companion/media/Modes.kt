package com.example.companion.media

/** Media mode switches. Audio is off until explicitly enabled (a separate button). */
class Modes {
    var isAudioEnabled: Boolean = false
        private set

    fun setAudioEnabled(enabled: Boolean) {
        isAudioEnabled = enabled
    }
}
