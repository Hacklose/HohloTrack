package com.example.companion.media

import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjection
import org.json.JSONObject
import org.webrtc.DataChannel
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.ScreenCapturerAndroid
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoCapturer
import org.webrtc.VideoSource
import org.webrtc.VideoTrack

/**
 * Captures the device screen via MediaProjection and streams it over a WebRTC
 * PeerConnection. Signaling (offer / ICE) is emitted through [sendSignal]; incoming
 * answer / ICE is fed back through [handleSignal].
 *
 * [start] takes the projection permission *result Intent* — ScreenCapturerAndroid creates
 * the MediaProjection from it internally (the MediaProjection object is not passed in).
 */
class ScreenPeer(
    private val context: Context,
    private val eglBase: EglBase,
    private val sendSignal: (String) -> Unit,
) {
    private var factory: PeerConnectionFactory? = null
    private var source: VideoSource? = null
    private var track: VideoTrack? = null
    private var capturer: VideoCapturer? = null
    private var surface: SurfaceTextureHelper? = null
    private var pc: PeerConnection? = null
    private var stopped = false

    private val observer = object : PeerConnection.Observer {
        override fun onIceCandidate(candidate: IceCandidate) {
            val msg = JSONObject()
                .put("type", "ice")
                .put("candidate", JSONObject()
                    .put("sdpMid", candidate.sdpMid ?: JSONObject.NULL)
                    .put("sdpMLineIndex", candidate.sdpMLineIndex)
                    .put("candidate", candidate.sdp))
            sendSignal(msg.toString())
        }
        override fun onSignalingChange(state: PeerConnection.SignalingState?) = Unit
        override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) = Unit
        override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
        override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) = Unit
        override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) = Unit
        override fun onAddStream(stream: MediaStream?) = Unit
        override fun onRemoveStream(stream: MediaStream?) = Unit
        override fun onDataChannel(channel: DataChannel?) = Unit
        override fun onRenegotiationNeeded() = Unit
    }

    fun start(projectionResultData: Intent, onError: (String) -> Unit) {
        try {
            ensureFactory()
            val f = factory ?: return
            val src = f.createVideoSource(/* isScreencast = */ true)
            val trk = f.createVideoTrack(TRACK_ID, src)
            source = src
            track = trk

            val peer = f.createPeerConnection(PeerConnection.RTCConfiguration(emptyList()), observer)
                ?: throw IllegalStateException("createPeerConnection returned null")
            pc = peer
            peer.addTrack(trk, listOf(STREAM_ID))

            val surf = SurfaceTextureHelper.create("screen-capture", eglBase.eglBaseContext)
            surface = surf
            val cap = ScreenCapturerAndroid(projectionResultData, object : MediaProjection.Callback() {
                override fun onStop() = stop("system_stopped")
            })
            capturer = cap
            cap.initialize(surf, context.applicationContext, src.capturerObserver)
            cap.startCapture(WIDTH, HEIGHT, FPS)

            peer.createOffer(object : SdpObserver {
                override fun onCreateSuccess(sdp: SessionDescription) {
                    peer.setLocalDescription(object : SdpObserver {
                        override fun onCreateSuccess(p0: SessionDescription?) = Unit
                        override fun onSetSuccess() {
                            val msg = JSONObject()
                                .put("type", "offer")
                                .put("sdp", JSONObject()
                                    .put("type", sdp.type.canonicalForm())
                                    .put("sdp", sdp.description))
                            sendSignal(msg.toString())
                        }
                        override fun onCreateFailure(p0: String?) = Unit
                        override fun onSetFailure(p0: String?) = onError(p0 ?: "setLocalDescription failed")
                    }, sdp)
                }
                override fun onSetSuccess() = Unit
                override fun onCreateFailure(p0: String?) = onError(p0 ?: "createOffer failed")
                override fun onSetFailure(p0: String?) = onError(p0 ?: "createOffer failed")
            }, MediaConstraints())
        } catch (e: Exception) {
            onError(e.message ?: "screen start failed")
        }
    }

    fun handleSignal(json: String) {
        try {
            val obj = JSONObject(json)
            when (obj.optString("type")) {
                "answer" -> {
                    val sdp = obj.optJSONObject("sdp") ?: return
                    val desc = SessionDescription(
                        SessionDescription.Type.fromCanonicalForm(sdp.getString("type")),
                        sdp.getString("sdp"),
                    )
                    pc?.setRemoteDescription(object : SdpObserver {
                        override fun onCreateSuccess(p0: SessionDescription?) = Unit
                        override fun onSetSuccess() = Unit
                        override fun onCreateFailure(p0: String?) = Unit
                        override fun onSetFailure(p0: String?) = Unit
                    }, desc)
                }
                "ice" -> {
                    val c = obj.optJSONObject("candidate") ?: return
                    pc?.addIceCandidate(
                        IceCandidate(c.optString("sdpMid", ""), c.getInt("sdpMLineIndex"), c.getString("candidate"))
                    )
                }
                "bye" -> stop("participant_left")
            }
        } catch (_: Exception) {
            // Ignore malformed signaling; the session is still running.
        }
    }

    fun stop(reason: String) {
        if (stopped) return
        stopped = true
        runCatching { capturer?.stopCapture() }
        capturer?.dispose()
        capturer = null
        surface?.dispose()
        surface = null
        source?.dispose()
        source = null
        track = null
        pc?.close()
        pc = null
    }

    private fun ensureFactory() {
        if (factory != null) return
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions.builder(context).createInitializationOptions()
        )
        factory = PeerConnectionFactory.builder().createPeerConnectionFactory()
    }

    companion object {
        private const val TRACK_ID = "screen"
        private const val STREAM_ID = "screen-stream"
        private const val WIDTH = 1280
        private const val HEIGHT = 720
        private const val FPS = 15
    }
}
