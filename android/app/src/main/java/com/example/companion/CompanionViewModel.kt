package com.example.companion

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.companion.net.ApiClient
import com.example.companion.net.SnapshotSender
import com.example.companion.net.StoredToken
import com.example.companion.net.TokenStore
import com.example.companion.pairing.isValidCode
import com.example.companion.pairing.sanitizeCode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class CompanionUiState(
    val serverUrl: String = "http://192.168.1.100:8000",
    val code: String = "",
    val pairing: Boolean = false,
    val error: String? = null,
    val deviceId: String? = null,
)

/** Orchestrates pairing and telemetry transmission to the self-hosted server. */
class CompanionViewModel(application: Application) : AndroidViewModel(application) {
    private val tokenStore = TokenStore(application)
    private val apiClient = ApiClient()
    private val collector = SnapshotCollector(AndroidStatusSource(application))
    private var stored: StoredToken? = tokenStore.load()

    private val _state = MutableStateFlow(CompanionUiState(deviceId = stored?.deviceId))
    val state: StateFlow<CompanionUiState> = _state.asStateFlow()

    fun onUrlChange(url: String) {
        _state.value = _state.value.copy(serverUrl = url)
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
        _state.value = s.copy(pairing = true, error = null)
        viewModelScope.launch {
            val claim = withContext(Dispatchers.IO) { apiClient.claim(s.serverUrl, s.code) }
            if (claim == null) {
                _state.value = _state.value.copy(pairing = false, error = "Не удалось привязать (проверьте адрес сервера и код)")
                return@launch
            }
            tokenStore.save(claim.deviceId, claim.deviceToken)
            stored = StoredToken(claim.deviceId, claim.deviceToken)
            startTelemetry(s.serverUrl, claim.deviceToken)
            _state.value = _state.value.copy(pairing = false, deviceId = claim.deviceId, error = null)
        }
    }

    private fun startTelemetry(baseUrl: String, token: String) {
        SnapshotSender(baseUrl).startPeriodic(viewModelScope, token, collector::collect)
    }
}
