package com.example.companion.media

import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.MediaConstraints
import org.webrtc.PeerConnectionFactory

/**
 * Microphone audio track. libwebrtc's audio device module wraps Android's AudioRecord
 * internally; this peer only owns the AudioSource/AudioTrack lifetime. Created only when
 * audio is explicitly enabled; [stop] releases the source and track.
 */
class AudioPeer(private val factory: PeerConnectionFactory) {
    private var source: AudioSource? = null
    private var track: AudioTrack? = null

    fun createTrack(): AudioTrack {
        val src = factory.createAudioSource(MediaConstraints())
        val trk = factory.createAudioTrack("mic", src)
        source = src
        track = trk
        return trk
    }

    fun stop() {
        track?.dispose()
        track = null
        source?.dispose()
        source = null
    }
}
