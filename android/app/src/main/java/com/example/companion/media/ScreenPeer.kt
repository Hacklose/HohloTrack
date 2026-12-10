package com.example.companion.media

import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjection
import android.os.Handler
import android.os.Looper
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
import java.util.concurrent.CopyOnWriteArrayList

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
    private val factory: PeerConnectionFactory,
    private val sendSignal: (String) -> Unit,
    private val onStopped: (String) -> Unit,
    private val turnHost: String? = null,
) {
    private var source: VideoSource? = null
    private var track: VideoTrack? = null
    private var capturer: VideoCapturer? = null
    private var surface: SurfaceTextureHelper? = null
    private var pc: PeerConnection? = null
    @Volatile private var stopped = false
    private val reofferHandler = Handler(Looper.getMainLooper())
    @Volatile private var offer: String? = null
    private val iceCandidates = CopyOnWriteArrayList<String>()
    private val pendingRemoteCandidates = CopyOnWriteArrayList<IceCandidate>()
    @Volatile private var answered = false
    @Volatile private var remoteSet = false

    private val observer = object : PeerConnection.Observer {
        override fun onIceCandidate(candidate: IceCandidate) {
            val msg = JSONObject()
                .put("type", "ice")
                .put("candidate", JSONObject()
                    .put("sdpMid", candidate.sdpMid ?: JSONObject.NULL)
                    .put("sdpMLineIndex", candidate.sdpMLineIndex)
                    .put("candidate", candidate.sdp))
            iceCandidates.add(msg.toString())
            sendSignal(msg.toString())
        }
        override fun onSignalingChange(state: PeerConnection.SignalingState?) = Unit
        override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {
            val reason = iceLossReason(state) ?: return
            stop(reason)
            onStopped(reason)
        }
        override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
        override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) = Unit
        override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) = Unit
        override fun onAddStream(stream: MediaStream?) = Unit
        override fun onRemoveStream(stream: MediaStream?) = Unit
        override fun onDataChannel(channel: DataChannel?) = Unit
        override fun onRenegotiationNeeded() = Unit
    }

    private val reoffer = object : Runnable {
        override fun run() {
            if (stopped || answered) return
            offer?.let { sendSignal(it) }
            for (c in iceCandidates) sendSignal(c)
            reofferHandler.postDelayed(this, RE_OFFER_MS)
        }
    }

    fun start(onError: (String) -> Unit) {
        val data = ProjectionHolder.savedData
        if (data == null) {
            onError("Нет разрешённого захвата экрана")
            return
        }
        try {
            val src = factory.createVideoSource(/* isScreencast = */ true)
            val trk = factory.createVideoTrack(TRACK_ID, src)
            source = src
            track = trk

            val peer = factory.createPeerConnection(peerConnectionConfig(turnHost), observer)
                ?: throw IllegalStateException("createPeerConnection returned null")
            pc = peer
            peer.addTrack(trk, listOf(STREAM_ID))
            peer.setBitrate(null, START_BITRATE / 1000, null)

            val surf = SurfaceTextureHelper.create("screen-capture", eglBase.eglBaseContext)
            surface = surf
            val cap = ScreenCapturerAndroid(data, object : MediaProjection.Callback() {
                override fun onStop() {
                    stop("system_stopped")
                    onStopped("system_stopped")
                }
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
                            offer = msg.toString()
                            sendSignal(msg.toString())
                            reofferHandler.postDelayed(reoffer, RE_OFFER_MS)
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
                    answered = true
                    reofferHandler.removeCallbacks(reoffer)
                    val conn = pc ?: return
                    conn.setRemoteDescription(object : SdpObserver {
                        override fun onCreateSuccess(p0: SessionDescription?) = Unit
                        override fun onSetSuccess() {
                            remoteSet = true
                            val queued = pendingRemoteCandidates
                            pendingRemoteCandidates.clear()
                            for (candidate in queued) {
                                runCatching { conn.addIceCandidate(candidate) }
                            }
                        }
                        override fun onCreateFailure(p0: String?) = Unit
                        override fun onSetFailure(p0: String?) = Unit
                    }, desc)
                }
                "ice" -> {
                    val c = obj.optJSONObject("candidate") ?: return
                    val candidate = IceCandidate(
                        c.optString("sdpMid", ""),
                        c.getInt("sdpMLineIndex"),
                        c.getString("candidate"),
                    )
                    if (!remoteSet) {
                        pendingRemoteCandidates.add(candidate)
                    } else {
                        runCatching { pc?.addIceCandidate(candidate) }
                    }
                }
                "bye" -> {
                    stop("participant_left")
                    onStopped("participant_left")
                }
            }
        } catch (_: Exception) {
            // Ignore malformed signaling; the session is still running.
        }
    }

    fun stop(reason: String) {
        if (stopped) return
        stopped = true
        answered = true
        remoteSet = false
        pendingRemoteCandidates.clear()
        reofferHandler.removeCallbacks(reoffer)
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

    companion object {
        private const val RE_OFFER_MS = 1000L
        private const val TRACK_ID = "screen"
        private const val STREAM_ID = "screen-stream"
        private const val WIDTH = 1280
        private const val HEIGHT = 720
        private const val FPS = 30
        /** Encoder seed (bps) for the screencast track; setBitrate works in kbps. */
        private const val START_BITRATE = 1_200_000
    }
}
