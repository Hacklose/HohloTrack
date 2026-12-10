package com.example.companion.media

import android.os.Handler
import android.os.Looper
import com.example.companion.net.iceJson
import com.example.companion.net.offerJson
import org.json.JSONObject
import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.DataChannel
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Microphone audio over WebRTC. libwebrtc's audio device module wraps Android's AudioRecord
 * internally; this peer only owns the AudioSource/AudioTrack lifetime and the PeerConnection.
 * Created only when audio is explicitly enabled; [stop] releases the source, track and pc.
 */
class AudioPeer(
    private val factory: PeerConnectionFactory,
    private val sendSignal: (String) -> Unit,
    private val onStopped: (String) -> Unit,
    private val turnHost: String? = null,
) {
    private var source: AudioSource? = null
    private var track: AudioTrack? = null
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

    fun start(onError: (String) -> Unit) {
        try {
            val src = factory.createAudioSource(MediaConstraints())
            val trk = factory.createAudioTrack(TRACK_ID, src)
            source = src
            track = trk

            val peer = factory.createPeerConnection(peerConnectionConfig(turnHost), observer)
                ?: throw IllegalStateException("createPeerConnection returned null")
            pc = peer
            peer.addTrack(trk, listOf(STREAM_ID))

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
            onError(e.message ?: "audio start failed")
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
                            // Flush ICE candidates that arrived while the remote description was
                            // pending; addIceCandidate() throws IllegalStateException before it is
                            // set, and the peer stops reoffering once answered, so a dropped
                            // candidate here would be lost for good (intermittent no-media).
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
        track?.dispose()
        track = null
        source?.dispose()
        source = null
        pc?.close()
        pc = null
    }

    companion object {
        private const val RE_OFFER_MS = 1000L
        private const val TRACK_ID = "mic"
        private const val STREAM_ID = "mic-stream"
    }
}
