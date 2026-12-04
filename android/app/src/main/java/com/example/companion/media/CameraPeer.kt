package com.example.companion.media

import android.content.Context
import org.webrtc.Camera2Enumerator
import org.webrtc.CameraVideoCapturer
import org.webrtc.EglBase
import org.webrtc.PeerConnectionFactory
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoCapturer
import org.webrtc.VideoSource
import org.webrtc.VideoTrack

/** Captures the device camera (Camera2) into a WebRTC VideoTrack. */
class CameraPeer(
    private val context: Context,
    private val eglBase: EglBase,
    private val factory: PeerConnectionFactory,
) {
    private var source: VideoSource? = null
    private var track: VideoTrack? = null
    private var capturer: VideoCapturer? = null
    private var surface: SurfaceTextureHelper? = null
    private var stopped = false

    private val eventsHandler = object : CameraVideoCapturer.CameraEventsHandler {
        override fun onCameraError(errorDescription: String) = stop()
        override fun onCameraDisconnected() = stop()
        override fun onCameraFreezed(errorDescription: String) = Unit
        override fun onCameraOpening(cameraName: String) = Unit
        override fun onFirstFrameAvailable() = Unit
        override fun onCameraClosed() = Unit
    }

    /** Pick the first available camera and start capturing into a VideoTrack (or null on failure). */
    fun start(): VideoTrack? {
        try {
            val enumerator = Camera2Enumerator(context)
            val deviceName = enumerator.deviceNames.firstOrNull() ?: return null
            val cap = enumerator.createCapturer(deviceName, eventsHandler)
            val src = factory.createVideoSource(/* isScreencast = */ false)
            val trk = factory.createVideoTrack("camera", src)
            source = src
            track = trk
            capturer = cap
            val surf = SurfaceTextureHelper.create("camera-capture", eglBase.eglBaseContext)
            surface = surf
            cap.initialize(surf, context.applicationContext, src.capturerObserver)
            cap.startCapture(CAM_WIDTH, CAM_HEIGHT, CAM_FPS)
            return trk
        } catch (_: Exception) {
            return null
        }
    }

    fun stop() {
        if (stopped) return
        stopped = true
        runCatching { capturer?.stopCapture() }
        capturer?.dispose()
        capturer = null
        surface?.dispose()
        surface = null
        source?.dispose()
        source = null
        track?.dispose()
        track = null
    }

    companion object {
        private const val CAM_WIDTH = 1280
        private const val CAM_HEIGHT = 720
        private const val CAM_FPS = 30
    }
}
