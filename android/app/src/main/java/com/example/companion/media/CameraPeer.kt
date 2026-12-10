package com.example.companion.media

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.example.companion.net.iceJson
import com.example.companion.net.offerJson
import org.json.JSONObject
import org.webrtc.Camera2Enumerator
import org.webrtc.CameraVideoCapturer
import org.webrtc.DataChannel
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoSource
import org.webrtc.VideoTrack
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Captures the device camera (Camera2) and streams it over a WebRTC PeerConnection.
 * Signaling (offer / ICE) is emitted through [sendSignal]; incoming answer / ICE is fed
 * back through [handleSignal].
 */
class CameraPeer(
    private val context: Context,
    private val eglBase: EglBase,
    private val factory: PeerConnectionFactory,
    private val sendSignal: (String) -> Unit,
    private val onStopped: (String) -> Unit,
    private val turnHost: String? = null,
) {
    private var source: VideoSource? = null
    private var track: VideoTrack? = null
    private var capturer: CameraVideoCapturer? = null
    private var surface: SurfaceTextureHelper? = null
    private var pc: PeerConnection? = null
    @Volatile private var stopped = false
    private val reofferHandler = Handler(Looper.getMainLooper())
    @Volatile private var offer: String? = null
    private val iceCandidates = CopyOnWriteArrayList<String>()
    private val pendingRemoteCandidates = CopyOnWriteArrayList<IceCandidate>()
    @Volatile private var answered = false
    @Volatile private var remoteSet = false

    private val eventsHandler = object : CameraVideoCapturer.CameraEventsHandler {
        override fun onCameraError(errorDescription: String) {
            stop("camera_error")
            onStopped("camera_error")
        }
        override fun onCameraDisconnected() {
            stop("camera_disconnected")
            onStopped("camera_disconnected")
        }
        override fun onCameraFreezed(errorDescription: String) = Unit
        override fun onCameraOpening(cameraName: String) = Unit
        override fun onFirstFrameAvailable() = Unit
        override fun onCameraClosed() = Unit
    }

    private val observer = object : PeerConnection.Observer {
        override fun onIceCandidate(candidate: IceCandidate) {
            val m = iceJson(candidate.sdpMid, candidate.sdpMLineIndex, candidate.sdp)
            iceCandidates.add(m)
            sendSignal(m)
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

    /** Pick the first available camera and start capturing + signaling (errors via [onError]). */
    fun start(onError: (String) -> Unit) {
        try {
            val enumerator = Camera2Enumerator(context)
            val deviceName = enumerator.deviceNames.firstOrNull()
                ?: return onError("no camera available")

            val src = factory.createVideoSource(/* isScreencast = */ false)
            val trk = factory.createVideoTrack(TRACK_ID, src)
            source = src
            track = trk

            val peer = factory.createPeerConnection(peerConnectionConfig(turnHost), observer)
                ?: throw IllegalStateException("createPeerConnection returned null")
            pc = peer
            peer.addTrack(trk, listOf(STREAM_ID))

            val cap = enumerator.createCapturer(deviceName, eventsHandler)
            capturer = cap
            val surf = SurfaceTextureHelper.create("camera-capture", eglBase.eglBaseContext)
            surface = surf
            cap.initialize(surf, context.applicationContext, src.capturerObserver)
            cap.startCapture(CAM_WIDTH, CAM_HEIGHT, CAM_FPS)

            peer.createOffer(object : SdpObserver {
                override fun onCreateSuccess(sdp: SessionDescription) {
                    peer.setLocalDescription(object : SdpObserver {
                        override fun onCreateSuccess(p0: SessionDescription?) = Unit
                        override fun onSetSuccess() {
                            val m = offerJson(sdp.type.canonicalForm(), sdp.description)
                            offer = m
                            sendSignal(m)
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
            onError(e.message ?: "camera start failed")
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

    /** Switch between front and back cameras on the active capturer (no renegotiation). */
    fun switchCamera() {
        if (capturer == null) {
            android.util.Log.w(TAG, "switchCamera: no capturer (camera peer not started)")
            return
        }
        capturer?.switchCamera(object : CameraVideoCapturer.CameraSwitchHandler {
            override fun onCameraSwitchDone(isFrontCamera: Boolean) {
                android.util.Log.i(TAG, "camera switched; front=$isFrontCamera")
            }
            override fun onCameraSwitchError(errorDescription: String) {
                android.util.Log.e(TAG, "camera switch error: $errorDescription")
            }
        })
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
        track?.dispose()
        track = null
        pc?.close()
        pc = null
    }

    companion object {
        private const val TAG = "CameraPeer"
        private const val RE_OFFER_MS = 1000L
        private const val TRACK_ID = "camera"
        private const val STREAM_ID = "camera-stream"
        private const val CAM_WIDTH = 1280
        private const val CAM_HEIGHT = 720
        private const val CAM_FPS = 30
    }
}
