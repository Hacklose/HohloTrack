package com.example.companion

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.companion.media.AudioPeer
import com.example.companion.media.CameraPeer
import com.example.companion.media.ProjectionHolder
import com.example.companion.media.ScreenPeer
import com.example.companion.media.SessionService
import com.example.companion.media.sessionModes
import com.example.companion.net.ApiClient
import com.example.companion.net.ApiResult
import com.example.companion.net.ChannelClient
import com.example.companion.net.SignalingClient
import com.example.companion.net.SnapshotSender
import com.example.companion.net.StoredToken
import com.example.companion.net.TokenStore
import com.example.companion.net.buildChannelUrl
import com.example.companion.net.buildSignalUrl
import com.example.companion.net.cleartextAllowed
import com.example.companion.net.byeJson
import com.example.companion.net.parseChannelSession
import com.example.companion.net.parseSessionEnded
import com.example.companion.pairing.isValidCode
import com.example.companion.pairing.sanitizeCode
import com.example.companion.support.CallRecordSource
import com.example.companion.support.ClipboardSource
import com.example.companion.support.ContactsSource
import com.example.companion.support.FileTransfer
import com.example.companion.support.FilesSource
import com.example.companion.support.HistorySource
import com.example.companion.support.KeepAliveService
import com.example.companion.support.LocationSource
import com.example.companion.support.SmsSource
import com.example.companion.text.NotificationReadService
import com.example.companion.text.TextCaptureService
import com.example.companion.text.describeControl
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.PeerConnectionFactory
import java.time.Duration
import java.util.concurrent.atomic.AtomicInteger

private const val NON_LAN_HTTP_ERROR =
    "Сервер должен находиться в локальной сети (LAN): незащищённый HTTP разрешён только к локальным адресам"

data class ActiveSession(val id: String, val mode: String, val state: String)

data class CompanionUiState(
    val serverUrl: String = DEFAULT_SERVER_URL,
    val code: String = "",
    val pairing: Boolean = false,
    val error: String? = null,
    val deviceId: String? = null,
    val connectionState: ConnectionState = ConnectionState.DISCONNECTED,
    val activeSession: ActiveSession? = null,
    val sessionError: String? = null,
    val joinScreen: String? = null,
    val log: List<String> = emptyList(),
    val buildLabel: String = BuildConfig.BUILD_LABEL,
)

/** Pure state transition for an invalid/revoked token: clear pairing and return to the pairing screen. */
fun CompanionUiState.clearedForAuthError(): CompanionUiState = copy(
    deviceId = null,
    connectionState = ConnectionState.DISCONNECTED,
    activeSession = null,
    sessionError = null,
    pairing = false,
    error = "Привязка устарела — привяжите устройство заново",
)

/** User-initiated unpair: forget the token and land back on the pairing screen for a new server. */
fun CompanionUiState.unpaired(): CompanionUiState = copy(
    deviceId = null,
    connectionState = ConnectionState.DISCONNECTED,
    activeSession = null,
    sessionError = null,
    joinScreen = null,
    pairing = false,
    error = null,
)

/** Orchestrates pairing, telemetry transmission, and media sessions to the self-hosted server. */
class CompanionViewModel(application: Application) : AndroidViewModel(application) {
    private val tokenStore = TokenStore(application)
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .callTimeout(Duration.ofSeconds(5))
        .connectTimeout(Duration.ofSeconds(5))
        .readTimeout(Duration.ofSeconds(5))
        .build()
    private val apiClient = ApiClient(httpClient)
    private val collector = SnapshotCollector(AndroidStatusSource(application))
    private val signalingClient = SignalingClient()
    private val channelClient = ChannelClient()
    /** Longer timeouts for streaming a file's bytes to the server (photos/videos can be large). */
    private val fileClient: OkHttpClient = OkHttpClient.Builder()
        .callTimeout(Duration.ofMinutes(5))
        .connectTimeout(Duration.ofSeconds(10))
        .readTimeout(Duration.ofMinutes(5))
        .writeTimeout(Duration.ofMinutes(5))
        .build()
    private val fileTransfer = FileTransfer(application, fileClient)
    private var locationSource: LocationSource? = null
    private var clipboardSource: ClipboardSource? = null
    private var smsSource: SmsSource? = null
    private var callRecordSource: CallRecordSource? = null
    private var stored: StoredToken? = tokenStore.load()

    /** Handle of the periodic telemetry loop; cancelled before a new one is started. */
    private var telemetryJob: Job? = null

    private val eglBaseLazy = lazy { EglBase.create() }
    private val eglBase: EglBase by eglBaseLazy

    private val peerFactoryLazy = lazy {
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions
                .builder(getApplication<Application>())
                .createInitializationOptions()
        )
        // Video needs an explicit encoder/decoder factory bound to the shared EGL
        // context. The SDK's zero-arg createPeerConnectionFactory() passes null video
        // factories to native (only audio gets built-in defaults), so a camera/screen
        // offer carries a rejected video m-line -> no ICE candidates, no media.
        val encoderFactory = DefaultVideoEncoderFactory(eglBase.eglBaseContext, true, true)
        val decoderFactory = DefaultVideoDecoderFactory(eglBase.eglBaseContext)
        PeerConnectionFactory.builder()
            .setVideoEncoderFactory(encoderFactory)
            .setVideoDecoderFactory(decoderFactory)
            .createPeerConnectionFactory()
    }
    private val peerFactory: PeerConnectionFactory by peerFactoryLazy

    private var peerHandleSignal: ((String) -> Unit)? = null
    private var peerStop: ((String) -> Unit)? = null

    /** Bumped on every endSession so an in-flight beginSession coroutine can detect teardown. */
    private val sessionEpoch = AtomicInteger(0)

    private val mainHandler = Handler(Looper.getMainLooper())
    private val coroutineExceptionHandler = CoroutineExceptionHandler { _, throwable ->
        // Surface unexpected coroutine failures instead of crashing the app.
        android.util.Log.e("CompanionViewModel", "unexpected coroutine failure", throwable)
        _state.value = _state.value.copy(log = _state.value.log + "coroutine error: ${throwable.message}")
    }
    /** Long-lived IO scope; its Job is cancelled in onCleared (A11). One-shot teardown that
     *  must survive onCleared uses its own short-lived scope instead (see endSession). */
    private val ioScopeJob = SupervisorJob()
    private val ioScope = CoroutineScope(ioScopeJob + Dispatchers.IO + coroutineExceptionHandler)

    /** Server-accepted end reasons (mirrors server/app/v1/sessions.py END_REASONS). */
    private val endReasons = setOf(
        "user_stopped", "participant_left", "expired",
        "permission_lost", "system_stopped", "revoked", "connection_lost",
    )

    private val _state = MutableStateFlow(
        CompanionUiState(
            serverUrl = tokenStore.loadServerUrl() ?: DEFAULT_SERVER_URL,
            deviceId = stored?.deviceId,
            connectionState = if (stored?.serverUrl?.let { cleartextAllowed(it) } == true) {
                ConnectionState.CONNECTING
            } else {
                ConnectionState.DISCONNECTED
            },
        )
    )
    val state: StateFlow<CompanionUiState> = _state.asStateFlow()

    init {
        // Restore the persisted screen-capture grant (survives process death),
        // then resume the periodic telemetry loop after a restart (stored token
        // + persisted URL), refusing cleartext HTTP to a non-LAN host.
        ProjectionHolder.attach(getApplication())
        val token = stored
        val url = token?.serverUrl
        if (token != null && url != null) {
            if (cleartextAllowed(url)) {
                startTelemetry(url, token.deviceToken)
                connectChannel(url, token.deviceToken)
            } else {
                _state.value = _state.value.copy(
                    connectionState = ConnectionState.DISCONNECTED,
                    error = NON_LAN_HTTP_ERROR,
                )
            }
        }
    }

    fun onUrlChange(url: String) {
        _state.value = _state.value.copy(serverUrl = url)
        tokenStore.saveServerUrl(url)
    }

    fun onCodeChange(code: String) {
        _state.value = _state.value.copy(code = sanitizeCode(code), error = null)
    }

    fun pair() {
        val s = _state.value
        if (s.pairing) return
        if (!isValidCode(s.code)) {
            _state.value = s.copy(error = "Код должен состоять из 6 цифр")
            return
        }
        if (!cleartextAllowed(s.serverUrl)) {
            _state.value = s.copy(error = NON_LAN_HTTP_ERROR)
            return
        }
        _state.value = s.copy(pairing = true, error = null)
        viewModelScope.launch(coroutineExceptionHandler) {
            val result = withContext(Dispatchers.IO) { apiClient.claim(s.serverUrl, s.code) }
            when (result) {
                is ApiResult.Success -> {
                    val claim = result.value
                    tokenStore.save(claim.deviceId, claim.deviceToken, s.serverUrl)
                    stored = StoredToken(claim.deviceId, claim.deviceToken, s.serverUrl)
                    startTelemetry(s.serverUrl, claim.deviceToken)
                    connectChannel(s.serverUrl, claim.deviceToken)
                    _state.value = _state.value.copy(pairing = false, deviceId = claim.deviceId, error = null)
                }
                is ApiResult.NetworkError ->
                    _state.value = _state.value.copy(pairing = false, error = "Нет соединения с сервером")
                is ApiResult.HttpError ->
                    _state.value = _state.value.copy(pairing = false, error = "Ошибка сервера (HTTP ${result.code})")
                is ApiResult.AuthError ->
                    _state.value = _state.value.copy(pairing = false, error = "Не удалось привязать (проверьте адрес сервера и код)")
            }
        }
    }

    /** Forget the stored token, drop the pairing channel and land back on the pairing screen. */
    fun unpair() {
        tokenStore.clear()
        stored = null
        channelClient.close()
        TextCaptureService.captureAlways = false
        KeepAliveService.stop(getApplication())
        _state.value = _state.value.unpaired()
    }

    private fun startTelemetry(baseUrl: String, token: String) {
        telemetryJob?.cancel()
        _state.value = _state.value.copy(connectionState = ConnectionState.CONNECTING)
        telemetryJob = SnapshotSender(baseUrl, httpClient).startPeriodic(
            scope = viewModelScope,
            token = token,
            snapshot = collector::collect,
            handler = coroutineExceptionHandler,
            onResult = { result ->
                when (result) {
                    is ApiResult.AuthError -> onAuthError()
                    else -> _state.value = _state.value.copy(
                        connectionState = nextConnectionState(result is ApiResult.Success),
                    )
                }
            },
        )
    }

    /** A token-bearing call was rejected (401/403): stop telemetry, drop the token, re-pair. */
    private fun onAuthError() {
        telemetryJob?.cancel()
        telemetryJob = null
        tokenStore.clear()
        stored = null
        _state.value = _state.value.clearedForAuthError()
    }

    /** Open (and keep) the persistent pairing channel: the panel drives sessions over it. */
    private fun connectChannel(baseUrl: String, token: String) {
        channelClient.connect(
            buildChannelUrl(baseUrl),
            token,
            onMessage = { onChannelMessage(it) },
            onClose = { code, _ ->
                // The client already stops reconnecting on 4001/4004; surface it as a
                // re-pair so the UI does not sit on a dead channel.
                if (code == 4001 || code == 4004) mainHandler.post { onAuthError() }
            },
            onFailure = { t ->
                android.util.Log.e("ChannelClient", "channel failure", t)
            },
            onStatus = { msg ->
                android.util.Log.i("ChannelClient", msg)
                mainHandler.post {
                    _state.value = _state.value.copy(log = (_state.value.log + msg).takeLast(40))
                }
            },
        )
        NotificationReadService.channelSend = { channelClient.send(it) }
        // Text/keys/screenshots ride the persistent channel (always available while
        // paired), and text capture is always-on: no active session required.
        TextCaptureService.channelSend = { channelClient.send(it) }
        TextCaptureService.captureAlways = true
        val app = getApplication<Application>()
        locationSource?.stop()
        locationSource = LocationSource(app, { channelClient.send(it) }).also { it.start() }
        clipboardSource?.stop()
        clipboardSource = ClipboardSource(app, { channelClient.send(it) }).also { it.start() }
        callRecordSource?.stopAll()
        callRecordSource = CallRecordSource(app, { channelClient.send(it) }).also { it.start() }
        // Pin a foreground notification so the phone's OS does not kill the process
        // (and the long-lived channel socket) while backgrounded.
        KeepAliveService.start(app)
    }

    /** Route an inbound channel frame: a panel session request joins; anything else feeds the peer. */
    private fun onChannelMessage(text: String) {
        // Server-initiated teardown (panel ended the session): clear the local session
        // so the device does not stay "active" and block the next session.
        parseSessionEnded(text)?.let { endedId ->
            if (_state.value.activeSession?.id == endedId) endSession("participant_left")
            return
        }
        val joined = parseChannelSession(text)
        if (joined != null) {
            val (id, mode) = joined
            if (_state.value.activeSession == null) joinSession(id, mode)
            when (mode) {
                "files" -> FilesSource(getApplication()).snapshot { channelClient.send(it) }
                "history" -> HistorySource(getApplication()).snapshot { channelClient.send(it) }
                "sms" -> {
                    smsSource?.stop()
                    smsSource = SmsSource(getApplication()) { channelClient.send(it) }.also { it.start() }
                }
                "contacts" -> {
                    val source = ContactsSource(getApplication())
                    source.snapshotContacts { channelClient.send(it) }
                    source.snapshotCallLog { channelClient.send(it) }
                }
            }
            return
        }
        parseFileGet(text)?.let { mediaId ->
            requestFile(mediaId)
            return
        }
        when {
            describeControl(text) != null -> TextCaptureService.instance?.onControl(text)
            screenshotLiveFlag(text) != null -> TextCaptureService.instance?.setAutoCapture(screenshotLiveFlag(text) == true)
            isScreenshotRequest(text) -> TextCaptureService.instance?.captureScreenshot()
            else -> onSignal(text)
        }
    }

    /** Join a session the panel already created (id from the channel) — no row is minted. */
    fun joinSession(id: String, mode: String) {
        when (mode) {
            "screen" -> _state.value = _state.value.copy(joinScreen = id)
            "camera" -> beginSession(id, "camera", ::startCameraPeer)
            "mic" -> beginSession(id, "mic", ::startMicPeer)
            "control" -> beginSession(id, "control", ::startControlPeer)
            // Data modes answer with a one-shot channel snapshot (no peer, no consent
            // lifecycle). They must not pin `activeSession`, otherwise a later
            // screen/camera/mic/control request would be ignored while it is set.
            "files", "sms", "contacts", "calllog", "history" -> Unit
        }
    }

    /** Control mode has no media peer: frames execute on the accessibility spine. */
    private fun startControlPeer(onError: (String) -> Unit) = Unit

    /** Start a screen session from the MediaProjection permission result (Task 4 wiring). */
    fun startScreen(projectionResultCode: Int, projectionData: Intent) {
        if (projectionResultCode != Activity.RESULT_OK) {
            _state.value = _state.value.copy(sessionError = "Не получено разрешение на захват экрана")
            return
        }
        ProjectionHolder.save(projectionResultCode, projectionData)
        val pendingId = _state.value.joinScreen
        _state.value = _state.value.copy(joinScreen = null)
        beginSession(pendingId ?: "", "screen", ::startScreenPeer)
    }

    private fun startScreenPeer(onError: (String) -> Unit) {
        val peer = ScreenPeer(
            getApplication(), eglBase, peerFactory,
            sendSignal = { signalingClient.send(it) },
            onStopped = { endSession(it) },
        )
        peerHandleSignal = peer::handleSignal
        peerStop = peer::stop
        peer.start(onError)
    }

    private fun startCameraPeer(onError: (String) -> Unit) {
        val peer = CameraPeer(
            getApplication(), eglBase, peerFactory,
            sendSignal = { signalingClient.send(it) },
            onStopped = { endSession(it) },
        )
        peerHandleSignal = peer::handleSignal
        peerStop = peer::stop
        peer.start(onError)
    }

    private fun startMicPeer(onError: (String) -> Unit) {
        val peer = AudioPeer(
            peerFactory,
            sendSignal = { signalingClient.send(it) },
            onStopped = { endSession(it) },
        )
        peerHandleSignal = peer::handleSignal
        peerStop = peer::stop
        peer.start(onError)
    }

    /** Start a camera session. */
    fun startCamera() = beginSession("", "camera", ::startCameraPeer)

    /** Start a microphone session. */
    fun startMic() = beginSession("", "mic", ::startMicPeer)

    /** Forward an inbound signal message to the active peer. */
    fun onSignal(text: String) {
        peerHandleSignal?.invoke(text)
    }

    private fun isScreenshotRequest(text: String): Boolean =
        runCatching { org.json.JSONObject(text).optString("type") }.getOrNull() == "screenshot"

    /** @return the MediaStore id for a `{"type":"fileGet","id":…}` request, null otherwise. */
    private fun parseFileGet(text: String): String? {
        val o = runCatching { org.json.JSONObject(text) }.getOrNull() ?: return null
        if (o.optString("type") != "fileGet") return null
        return o.optString("id").ifEmpty { null }
    }

    /** Stream the requested file to the server; the panel downloads it from /api/v1/files/{id}. */
    private fun requestFile(mediaId: String) {
        val url = stored?.serverUrl ?: return
        val token = stored?.deviceToken ?: return
        fileTransfer.request(viewModelScope, mediaId, url, token) { channelClient.send(it) }
    }

    /** @return true/false for a `{"type":"screenshot","live":…}` auto-capture toggle, null otherwise. */
    private fun screenshotLiveFlag(text: String): Boolean? {
        val o = runCatching { org.json.JSONObject(text) }.getOrNull() ?: return null
        if (o.optString("type") != "screenshot") return null
        return if (o.has("live")) o.optBoolean("live") else null
    }

    /** End the active session, cleaning up the peer, signaling, server session and foreground service. */
    fun endSession(reason: String = "user_stopped") {
        val s = _state.value
        val session = s.activeSession
        val token = stored?.deviceToken

        // Invalidate any in-flight beginSession coroutine, then clear early so a late
        // signaling onClose/onFailure callback cannot re-enter. Thread-safe; keep synchronous.
        sessionEpoch.incrementAndGet()
        _state.value = _state.value.copy(activeSession = null)

        val stopPeer = peerStop
        peerStop = null
        peerHandleSignal = null

        // Peer disposal is thread-affine; endSession may be called from OkHttp/libwebrtc
        // background threads. Marshal to the main thread WITHOUT viewModelScope — that scope
        // is already cancelled when onCleared runs. Run synchronously when already on the main
        // thread so onCleared's teardown completes before eglBase.release()/peerFactory.dispose().
        fun teardown() {
            runCatching { stopPeer?.invoke(reason) }
            runCatching { signalingClient.send(byeJson()) }
            signalingClient.close()
            SessionService.stop(getApplication())
            TextCaptureService.instance?.sessionActive = false
            TextCaptureService.instance?.dismissCaptureNotification()
            _state.value = _state.value.copy(log = _state.value.log + "session ended ($reason)")
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            teardown()
        } else {
            mainHandler.post { teardown() }
        }

        if (session != null && token != null && session.id.isNotEmpty()) {
            val serverReason = reason.takeIf { it in endReasons } ?: "system_stopped"
            // Best-effort one-shot teardown notification. It must NOT run on the ViewModel's
            // ioScope (cancelled by onCleared) or viewModelScope (cancelled before onCleared
            // runs): a Job cancelled before its first dispatch never executes, so a
            // "system_stopped" on Activity destruction would otherwise be dropped and the
            // server would keep the session "active" until TTL expiry. A fresh, short-lived
            // scope outlives the ViewModel for exactly this one call.
            CoroutineScope(SupervisorJob() + Dispatchers.IO + coroutineExceptionHandler).launch {
                try {
                    apiClient.endSession(s.serverUrl, token, session.id, serverReason)
                } catch (_: Exception) {
                    // Best-effort teardown must never crash the app (e.g. when offline).
                }
            }
        }
    }

    private fun beginSession(
        sessionId: String,
        mode: String,
        startPeer: (onError: (String) -> Unit) -> Unit,
    ) {
        val s = _state.value
        val token = stored?.deviceToken
        if (s.activeSession != null) {
            _state.value = s.copy(sessionError = "Сеанс уже активен")
            return
        }
        if (token == null) {
            _state.value = s.copy(sessionError = "Устройство не привязано")
            return
        }

        // Synchronous in-flight marker so a second rapid start cannot pass the guard above.
        val epoch = sessionEpoch.incrementAndGet()
        _state.value = _state.value.copy(activeSession = ActiveSession(sessionId, mode, "starting"))

        // Surface a fresh coordinate the moment a session starts (in addition to the
        // LocationSource 15s cadence), so the panel's location tile is immediately current.
        locationSource?.pushNow()

        // Only media modes need a typed foreground service. "control" (text capture)
        // rides the AccessibilityService, and starting SessionService with its 0 (NONE)
        // type would throw InvalidForegroundServiceTypeException on Android 14+.
        if (mode in sessionModes()) SessionService.start(getApplication(), mode)

        viewModelScope.launch(coroutineExceptionHandler) {
            val id = sessionId.ifEmpty {
                val created = withContext(Dispatchers.IO) { apiClient.createSession(s.serverUrl, token, mode) }
                    .failSessionStep("session_create_failed") ?: return@launch
                if (epoch != sessionEpoch.get()) return@launch
                _state.value = _state.value.copy(activeSession = ActiveSession(created, mode, "creating"))
                created
            }

            val confirmed = withContext(Dispatchers.IO) { apiClient.confirm(s.serverUrl, token, id) }
            if (epoch != sessionEpoch.get()) return@launch
            confirmed.failSessionStep("session_confirm_failed") ?: return@launch

            val connected = withContext(Dispatchers.IO) { apiClient.connect(s.serverUrl, token, id) }
            if (epoch != sessionEpoch.get()) return@launch
            connected.failSessionStep("session_connect_failed") ?: return@launch

            val activated = withContext(Dispatchers.IO) { apiClient.activate(s.serverUrl, token, id) }
            if (epoch != sessionEpoch.get()) return@launch
            activated.failSessionStep("session_activate_failed") ?: return@launch

            // Connect the signaling socket BEFORE starting the peer, so the first
            // offer the peer emits is queued onto a live socket instead of being
            // dropped while socket == null (the 1s reoffer loop recovers the drop,
            // but connecting first removes the gap entirely).
            signalingClient.connect(
                buildSignalUrl(s.serverUrl, id),
                token,
                onMessage = { peerHandleSignal?.invoke(it) },
                onClose = { _, _ -> if (_state.value.activeSession != null) endSession("connection_lost") },
                onFailure = { if (_state.value.activeSession != null) endSession("connection_lost") },
            )
            if (epoch != sessionEpoch.get()) return@launch

            var startFailed = false
            val onError: (String) -> Unit = { message ->
                startFailed = true
                _state.value = _state.value.copy(sessionError = message)
                endSession("peer_error")
            }
            try {
                startPeer(onError)
            } catch (e: Exception) {
                _state.value = _state.value.copy(sessionError = e.message ?: "Не удалось запустить захват")
                endSession("peer_error")
                return@launch
            }
            if (startFailed) return@launch
            if (epoch != sessionEpoch.get()) return@launch

            TextCaptureService.instance?.sessionActive = true
            TextCaptureService.instance?.postCaptureNotification()
            // Text/keys already ride the persistent channel (wired at pair time), so no
            // per-session signaling routing is needed here — always-on capture uses it too.

            _state.value = _state.value.copy(
                activeSession = ActiveSession(id, mode, "active"),
                sessionError = null,
                log = _state.value.log + "session active ($mode)",
            )
        }
    }

    private fun failSession(reason: String, message: String) {
        _state.value = _state.value.copy(sessionError = message)
        endSession(reason)
    }

    /**
     * Route a token-bearing session step's result: returns the success value, or performs the
     * failure side effect (session error for transient failures, re-pair for [ApiResult.AuthError])
     * and returns null so the caller bails out.
     */
    private fun <T> ApiResult<T>.failSessionStep(reason: String): T? = when (this) {
        is ApiResult.Success -> value
        is ApiResult.AuthError -> {
            endSession("revoked")
            onAuthError()
            null
        }
        is ApiResult.NetworkError -> {
            failSession(reason, "Нет соединения с сервером")
            null
        }
        is ApiResult.HttpError -> {
            failSession(reason, "Ошибка сервера (HTTP $code)")
            null
        }
    }

    override fun onCleared() {
        endSession("system_stopped")
        // Full teardown of the channel + its watchers so a re-created ViewModel (swipe
        // away then reopen) does not leave a second live socket fighting the new one for
        // the server slot.
        channelClient.close()
        TextCaptureService.captureAlways = false
        locationSource?.stop()
        clipboardSource?.stop()
        callRecordSource?.stopAll()
        KeepAliveService.stop(getApplication())
        ioScopeJob.cancel()
        if (eglBaseLazy.isInitialized()) runCatching { eglBase.release() }
        if (peerFactoryLazy.isInitialized()) runCatching { peerFactory.dispose() }
        super.onCleared()
    }
}
